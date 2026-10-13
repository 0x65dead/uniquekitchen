-- Content-addressed storage means one provider object, many upload intents.
--
-- `media_upload_intents.provider_file_id` was created UNIQUE in 0015, encoding
-- the assumption that each upload produces its own object at the provider.
-- Pinata is content-addressed and does not work that way: uploading bytes it
-- already holds returns the ORIGINAL object — same id, same name, same
-- keyvalues — rather than storing a second copy. So the second, third and
-- hundredth upload of the same photograph all resolve to one provider id, and
-- the UNIQUE constraint turned every one of them into a failed confirmation.
--
-- The invariant is simply false, and it was not protecting anything that is
-- not already protected: whether a caller may use an object is decided in
-- `src/app/api/media/complete/route.ts` before any row is written — public
-- objects are staff-created and already world-readable by CID, private ones
-- are accepted only for the customer they already belong to — and an intent
-- is still consumed exactly once, under `FOR UPDATE`, via `completed_at`.
--
-- The column stays, and gains a plain index in place of the unique one it is
-- losing: knowing which provider object an intent resolved to is worth having
-- for support and for audit. It just is not unique, and never could have been.

ALTER TABLE media_upload_intents
  DROP CONSTRAINT IF EXISTS media_upload_intents_provider_file_id_key;

CREATE INDEX IF NOT EXISTS media_upload_intents_provider_file_idx
  ON media_upload_intents(provider_file_id)
  WHERE provider_file_id IS NOT NULL;
