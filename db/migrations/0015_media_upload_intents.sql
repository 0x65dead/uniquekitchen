-- Short-lived, owner-bound intents for browser-to-Pinata uploads.
--
-- Large files must go from the browser directly to Pinata: Vercel Functions
-- reject request bodies above their platform payload limit before application
-- code can inspect them. The app still authorizes every intent and completion;
-- the signed URL only limits one upload's network, size, MIME and metadata.

CREATE TABLE media_upload_intents (
  id                uuid PRIMARY KEY,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  visibility        media_visibility NOT NULL,
  entity_type       text NOT NULL,
  entity_id         uuid,
  filename          text NOT NULL,
  mime_type         text NOT NULL,
  size_bytes        bigint NOT NULL CHECK (size_bytes > 0),
  alt_text          text,
  sort_order        integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  expires_at        timestamptz NOT NULL,
  provider_file_id  text UNIQUE,
  media_id          uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  completed_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX media_upload_intents_user_idx
  ON media_upload_intents(user_id, created_at DESC);

CREATE INDEX media_upload_intents_expiry_idx
  ON media_upload_intents(expires_at)
  WHERE completed_at IS NULL;
