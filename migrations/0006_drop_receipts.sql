-- Retire the unused receipt storage (MIL-185). Scanning a receipt only reads
-- the photo now and the add form no longer accepts one, so nothing writes a
-- receipt row and nothing reads it. Drop the table rather than leave it unused.

DROP TABLE IF EXISTS receipts;
