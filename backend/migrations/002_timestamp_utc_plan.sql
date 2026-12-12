-- Optional Non-Destructive Timestamp Standardization Plan (PostgreSQL)
-- Purpose: Upgrade legacy `timestamp without time zone` columns created prior to
-- the UTC DateTime(timezone=True) model update so all tables store TIMESTAMPTZ.
--
-- IMPORTANT:
-- 1. Back up the database before running:
--      pg_dump -U postgres trustvault > trustvault_backup.sql
-- 2. Verify your PostgreSQL session/server timezone (`SHOW TIMEZONE;`) matches
--    the timezone in which legacy timestamps were written (e.g., 'Asia/Kolkata' or 'UTC').
-- 3. Replace 'UTC' below if legacy rows were inserted in another local server timezone.

BEGIN;

ALTER TABLE users
    ALTER COLUMN created_at TYPE TIMESTAMP WITH TIME ZONE
    USING created_at AT TIME ZONE 'UTC';

ALTER TABLE documents
    ALTER COLUMN uploaded_at TYPE TIMESTAMP WITH TIME ZONE
    USING uploaded_at AT TIME ZONE 'UTC';

ALTER TABLE document_shares
    ALTER COLUMN created_at TYPE TIMESTAMP WITH TIME ZONE
    USING created_at AT TIME ZONE 'UTC',
    ALTER COLUMN revoked_at TYPE TIMESTAMP WITH TIME ZONE
    USING revoked_at AT TIME ZONE 'UTC';

COMMIT;
