from pydantic_settings import BaseSettings
from pydantic import field_validator
from typing import List

class Settings(BaseSettings):
    # App
    APP_ENV: str = "development"
    SECRET_KEY: str = "change-me-in-production"

    # Database
    DATABASE_URL: str = "postgresql+asyncpg://localhost/float"
    ASYNC_DATABASE_URL: str = ""

    @field_validator('DATABASE_URL', mode='before')
    @classmethod
    def fix_database_url(cls, v: str) -> str:
        if v.startswith('postgres://'):
            return v.replace('postgres://', 'postgresql+asyncpg://', 1)
        if v.startswith('postgresql://'):
            return v.replace('postgresql://', 'postgresql+asyncpg://', 1)
        return v
    
    # Print every database query with its values. Off unless asked for: the values are families'
    # records, and printed they end up in the Railway logs — every 15 minutes from the scheduled
    # jobs alone. Set SQL_ECHO=true locally to see queries.
    SQL_ECHO: bool = False

    # Auth
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    
    # Email (Resend)
    RESEND_API_KEY: str = ""
    RESEND_FROM_EMAIL: str = "onboarding@resend.dev"
    RESEND_FROM_NAME: str = "Float"
    BASE_URL: str = "http://localhost:5173"
    # The public website (floatcbt.com), separate from the app at BASE_URL. Co-design permission
    # links point here.
    WEBSITE_URL: str = "https://floatcbt.com"

    # How a new practice gets in. "approval": the Request access form saves a request and a Float
    # admin approves it. "open": the same form approves it straight away and sends the setup link.
    # docs/plans/clinician-practice-onboarding.md, step 7.
    PRACTICE_SIGNUP_MODE: str = "approval"

    # The practice the Reset demo button rebuilds (its organization id). Empty: there is no demo,
    # and the button refuses. It never touches any other practice. docs/plans/demo-reset.md
    DEMO_PRACTICE_ID: str = ""

    # Clinician feedback becomes GitHub issues (docs/plans/clinician-feedback-link.md). A
    # fine-grained token from the odea-agent account with Issues read/write on this repository
    # only. Empty means feedback is saved but not sent; it goes once the token is set.
    GITHUB_FEEDBACK_TOKEN: str = ""
    GITHUB_FEEDBACK_REPO: str = "peteodeasf/float"

    # SMS (Twilio)
    TWILIO_ACCOUNT_SID: str = ""
    TWILIO_AUTH_TOKEN: str = ""
    TWILIO_PHONE_NUMBER: str = ""

    # Anthropic
    ANTHROPIC_API_KEY: str = ""

    # Mux, for Float's own videos (docs/plans/videos.md). The access token lists videos and makes
    # them private; the signing key signs the short-lived pass each play needs. Empty means no
    # videos are offered. Set in Railway for production; a separate Mux development environment's
    # keys on the Mac mini. MUX_SIGNING_PRIVATE_KEY is the base64 text Mux shows, as is.
    MUX_TOKEN_ID: str = ""
    MUX_TOKEN_SECRET: str = ""
    MUX_SIGNING_KEY_ID: str = ""
    MUX_SIGNING_PRIVATE_KEY: str = ""

    # Google Speech-to-Text, for monitoring by voice (docs/plans/monitoring-just-say-it.md): a
    # service account's JSON key, pasted whole. Empty means recording is not offered; typing a
    # quick note still works. Google's "data logging" must stay off for patient data.
    GOOGLE_SPEECH_CREDENTIALS: str = ""
    GOOGLE_SPEECH_LOCATION: str = "us"
    GOOGLE_SPEECH_MODEL: str = "chirp_3"
    # Recorded sessions wait here while Google transcribes them, then are deleted
    # (docs/plans/session-recording.md). Same Google project and HIPAA agreement. Empty means
    # recording a session is not offered.
    GOOGLE_RECORDINGS_BUCKET: str = ""

    # The teen data testing page (/teen-test, docs/plans/teen-data-testing.md). On, a signed-in
    # teen may say WHEN an exposure was done or found too hard, and fill in three weeks of made-up
    # history. Off, both are refused. MUST be off before the first real family: back-dating must
    # never be possible for a real teen.
    TEEN_DATA_TESTING: bool = False

    # Clinician logins who may read the co-design sign-up list at /codesign/signups in the web app:
    # comma-separated emails, matched ignoring case and spaces. Empty means nobody. The list holds
    # minors' names and emails, so it is set by hand on Railway and never in code.
    # docs/plans/codesign-viewer.md
    CODESIGN_VIEWERS: str = ""
    # Who is emailed a summary of every co-design sign-up when someone signs up or a parent answers
    # the permission form: comma-separated emails. Empty means nobody, so nothing is sent until it
    # is set by hand on Railway. docs/plans/codesign-signup.md, "Telling the team"
    CODESIGN_NOTIFY_EMAILS: str = ""

    # CORS
    ALLOWED_ORIGINS: List[str] = ["http://localhost:3000", "http://localhost:5173", "http://localhost:5174", "http://localhost:8081", "https://floatcbt.com", "https://www.floatcbt.com"]
    
    class Config:
        env_file = ".env"

settings = Settings()
