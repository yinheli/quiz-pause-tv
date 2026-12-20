ALTER TABLE devices ADD COLUMN bound_seq bigserial NOT NULL;
CREATE INDEX devices_bound_seq_idx ON devices(bound_seq);
