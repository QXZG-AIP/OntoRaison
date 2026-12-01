CREATE TABLE channels (
  channel_code text NOT NULL PRIMARY KEY,
  channel_name text NOT NULL,
  channel_type text NOT NULL
);

CREATE TABLE products (
  product_id   text NOT NULL PRIMARY KEY,
  product_name text NOT NULL,
  category     text NOT NULL,
  list_price   integer NOT NULL,
  is_available boolean NOT NULL
);

CREATE TABLE orders (
  order_id       text NOT NULL PRIMARY KEY,
  channel_code   text NOT NULL REFERENCES channels (channel_code),
  user_id        text NOT NULL,
  status         text NOT NULL CHECK (status IN ('created', 'paid', 'shipped', 'done', 'cancelled', 'refunded')),
  is_test_order  boolean NOT NULL,
  is_gift        boolean NOT NULL,
  created_at     timestamp NOT NULL,
  paid_at        timestamp,
  gmv            integer NOT NULL,
  paid_amount    integer NOT NULL,
  refund_amount  integer NOT NULL,
  avg_item_price integer NOT NULL
);

CREATE TABLE order_items (
  order_id    text NOT NULL REFERENCES orders (order_id),
  product_id  text NOT NULL REFERENCES products (product_id),
  quantity    integer NOT NULL,
  item_amount integer NOT NULL,
  PRIMARY KEY (order_id, product_id)
);

CREATE TABLE channel_targets (
  channel_code  text NOT NULL REFERENCES channels (channel_code),
  target_month  text NOT NULL,
  target_amount integer NOT NULL,
  PRIMARY KEY (channel_code, target_month)
);
