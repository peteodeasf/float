"""Deleting a patient and everything that is theirs.

The list of what to delete is not written out by hand. It is read from the database's own foreign
keys at the moment of the delete, starting from the patient's profile and their user account. A
hand-written list went stale every time a table was added — each new table that pointed at the
patient made the admin's Delete fail on a foreign key.

What happens to a row that points at something being deleted:

- **ON DELETE SET NULL** — the row stays and the pointer is cleared. These rows record who did
  something (who reviewed an access request, who sent a setup link) and are not the patient's.
- **Anything else** (CASCADE, or no ON DELETE at all) — the row is the patient's, and is deleted,
  after whatever points at it in turn.

Rows are never deleted by being *pointed at from* patient data: a parent's account, the clinician,
the organization and shared tools are what patient rows point TO, and they stay. A parent linked to
the child loses only that link and their rows on this child's plan.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


@dataclass(frozen=True)
class _ForeignKey:
    child: str
    child_cols: tuple[str, ...]
    parent: str
    parent_cols: tuple[str, ...]
    set_null: bool


_FOREIGN_KEYS = text("""
    SELECT c.conrelid::regclass::text  AS child,
           c.confrelid::regclass::text AS parent,
           c.confdeltype = 'n'         AS set_null,
           ARRAY(SELECT a.attname FROM unnest(c.conkey) WITH ORDINALITY k(n, o)
                 JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n
                 ORDER BY k.o)::text[]  AS child_cols,
           ARRAY(SELECT a.attname FROM unnest(c.confkey) WITH ORDINALITY k(n, o)
                 JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.n
                 ORDER BY k.o)::text[]  AS parent_cols
      FROM pg_constraint c
     WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
""")


async def _foreign_keys(db: AsyncSession) -> dict[str, list[_ForeignKey]]:
    """Every foreign key, grouped by the table it points at."""
    by_parent: dict[str, list[_ForeignKey]] = {}
    for r in (await db.execute(_FOREIGN_KEYS)).mappings():
        fk = _ForeignKey(r["child"], tuple(r["child_cols"]), r["parent"],
                         tuple(r["parent_cols"]), r["set_null"])
        by_parent.setdefault(fk.parent, []).append(fk)
    return by_parent


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _names(cols: tuple[str, ...]) -> str:
    return ", ".join(_q(c) for c in cols)


async def _delete_rows(
    db: AsyncSession,
    fks: dict[str, list[_ForeignKey]],
    table: str,
    where: str,
    params: dict,
    path: tuple[str, ...] = (),
) -> None:
    """Delete the rows of `table` matching `where`, after clearing or deleting what points at them.

    `table` comes from pg_catalog (already quoted where it needs to be); `where` is SQL built here
    from catalog names, with the patient's ids passed only as bound parameters.
    """
    if not (await db.execute(text(f"SELECT EXISTS (SELECT 1 FROM {table} WHERE {where})"), params)).scalar():
        return
    path = (*path, table)
    for fk in fks.get(table, []):
        pointing = (f"({_names(fk.child_cols)}) IN "
                    f"(SELECT {_names(fk.parent_cols)} FROM {table} WHERE {where})")
        if fk.set_null or fk.child == table:
            # A row that only remembers who did something, or a row pointing at another row of
            # its own table (a sub-step at its parent): clear the pointer. Same-table rows that
            # are the patient's are deleted below with the rest.
            sets = ", ".join(f"{_q(c)} = NULL" for c in fk.child_cols)
            await db.execute(text(f"UPDATE {fk.child} SET {sets} WHERE {pointing}"), params)
        elif fk.child in path:
            raise RuntimeError(f"Foreign keys loop through {fk.child}; cannot delete patient")
        else:
            await _delete_rows(db, fks, fk.child, pointing, params, path)
    await db.execute(text(f"DELETE FROM {table} WHERE {where}"), params)


async def _account_is_only_this_patient(db: AsyncSession, user_id, patient_id) -> bool:
    """True if the login is used for nothing but this one patient.

    Walking down from an account deletes everything that points at it. If the same login were also
    a clinician, that would reach the clinician's profile and from there every one of their
    patients. Normal sign-up keeps roles apart, but test data can have an account with two roles.
    """
    return not (await db.execute(text("""
        SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = :uid AND role <> 'patient')
            OR EXISTS (SELECT 1 FROM practitioner_profiles WHERE user_id = :uid)
            OR EXISTS (SELECT 1 FROM practice_manager_profiles WHERE user_id = :uid)
            OR EXISTS (SELECT 1 FROM patient_profiles WHERE user_id = :uid AND id <> :pid)
    """), {"uid": user_id, "pid": patient_id})).scalar()


async def delete_patient_and_account(db: AsyncSession, patient_id: uuid.UUID) -> bool:
    """Delete the patient's profile and everything that is theirs. Delete their login too, unless
    the same login is also used for something else (another role or profile); then only its
    patient role goes.

    Returns False if there is no such patient. Does not commit."""
    user_id = (await db.execute(
        text("SELECT user_id FROM patient_profiles WHERE id = :pid"), {"pid": patient_id},
    )).scalar()
    if user_id is None:
        return False
    remove_login = await _account_is_only_this_patient(db, user_id, patient_id)
    fks = await _foreign_keys(db)
    await _delete_rows(db, fks, "patient_profiles", "id = :pid", {"pid": patient_id})
    if remove_login:
        await _delete_rows(db, fks, "users", "id = :uid", {"uid": user_id})
    else:
        other_profiles = (await db.execute(
            text("SELECT EXISTS (SELECT 1 FROM patient_profiles WHERE user_id = :uid)"),
            {"uid": user_id})).scalar()
        if not other_profiles:
            await db.execute(text("DELETE FROM user_roles WHERE user_id = :uid AND role = 'patient'"),
                             {"uid": user_id})
    return True


async def delete_parent_account(db: AsyncSession, user_id: uuid.UUID) -> bool:
    """Delete a parent's login and everything that points at it, like the demo reset's parents
    (app/demo/reset.py). Deletes nothing and returns False if the login is also anything else: a
    clinician's or manager's account would reach their patients. Does not commit."""
    other_use = (await db.execute(text("""
        SELECT EXISTS (SELECT 1 FROM user_roles WHERE user_id = :uid AND role <> 'parent')
            OR EXISTS (SELECT 1 FROM practitioner_profiles WHERE user_id = :uid)
            OR EXISTS (SELECT 1 FROM practice_manager_profiles WHERE user_id = :uid)
            OR EXISTS (SELECT 1 FROM patient_profiles WHERE user_id = :uid)
    """), {"uid": user_id})).scalar()
    if other_use:
        return False
    await _delete_rows(db, await _foreign_keys(db), "users", "id = :uid", {"uid": user_id})
    return True
