CREATE TABLE lines (
  line_id    text NOT NULL PRIMARY KEY,
  line_name  text NOT NULL,
  plant_name text NOT NULL
);

CREATE TABLE stations (
  station_id   text NOT NULL PRIMARY KEY,
  line_id      text NOT NULL REFERENCES lines (line_id),
  station_name text NOT NULL,
  sequence_no  integer NOT NULL,
  is_paypoint  boolean NOT NULL
);

CREATE TABLE shifts (
  shift_id       text NOT NULL PRIMARY KEY,
  line_id        text NOT NULL REFERENCES lines (line_id),
  shift_date     date NOT NULL,
  shift_type     text NOT NULL CHECK (shift_type IN ('早班', '晚班')),
  planned_output integer NOT NULL
);

CREATE TABLE station_shift_stats (
  station_id          text NOT NULL REFERENCES stations (station_id),
  shift_id            text NOT NULL REFERENCES shifts (shift_id),
  good_count          integer NOT NULL,
  cycle_count         integer NOT NULL,
  cycle_seconds_total integer NOT NULL,
  target_takt_seconds integer NOT NULL,
  downtime_minutes    integer NOT NULL,
  PRIMARY KEY (station_id, shift_id)
);

CREATE TABLE cycle_events (
  cycle_id         bigint NOT NULL PRIMARY KEY,
  station_id       text NOT NULL,
  shift_id         text NOT NULL,
  started_at       timestamp NOT NULL,
  duration_seconds integer NOT NULL,
  FOREIGN KEY (station_id, shift_id) REFERENCES station_shift_stats (station_id, shift_id)
);
