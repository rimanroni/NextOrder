/**
 * Local-first schema. Every business table is partitioned by store_id so
 * switching stores can never blend data. All timestamps are epoch milliseconds.
 */
export const SCHEMA_VERSION = 5;

export const MIGRATIONS: { version: number; statements: string[] }[] = [
  {
    version: 1,
    statements: [
      `CREATE TABLE IF NOT EXISTS schema_meta (
        version INTEGER NOT NULL
      );`,

      `CREATE TABLE IF NOT EXISTS stores (
        id TEXT PRIMARY KEY,
        site_url TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        currency TEXT NOT NULL DEFAULT 'BDT',
        currency_symbol TEXT NOT NULL DEFAULT '৳',
        locale TEXT,
        avatar_url TEXT,
        auth_type TEXT NOT NULL DEFAULT 'app_password',
        username TEXT,
        bridge_secret TEXT NOT NULL,
        push_enabled INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1,
        wc_version TEXT,
        created_at INTEGER NOT NULL,
        last_sync_orders INTEGER,
        last_sync_products INTEGER,
        last_sync_customers INTEGER
      );`,

      `CREATE TABLE IF NOT EXISTS orders (
        store_id TEXT NOT NULL,
        id INTEGER NOT NULL,
        number TEXT NOT NULL,
        status TEXT NOT NULL,
        date_created INTEGER NOT NULL,
        date_modified INTEGER NOT NULL,
        currency TEXT NOT NULL,
        currency_symbol TEXT NOT NULL,
        total TEXT NOT NULL DEFAULT '0',
        subtotal TEXT NOT NULL DEFAULT '0',
        shipping_total TEXT NOT NULL DEFAULT '0',
        discount_total TEXT NOT NULL DEFAULT '0',
        tax_total TEXT NOT NULL DEFAULT '0',
        payment_method TEXT,
        payment_method_title TEXT,
        payment_status TEXT,
        customer_id INTEGER,
        customer_name TEXT,
        customer_email TEXT,
        customer_phone TEXT,
        billing TEXT,
        shipping TEXT,
        customer_note TEXT,
        line_items TEXT,
        shipping_lines TEXT,
        sync_status TEXT NOT NULL DEFAULT 'synced',
        synced_at INTEGER NOT NULL,
        PRIMARY KEY (store_id, id)
      );`,

      `CREATE TABLE IF NOT EXISTS order_notes (
        store_id TEXT NOT NULL,
        order_id INTEGER NOT NULL,
        id INTEGER NOT NULL,
        author TEXT,
        author_email TEXT,
        content TEXT NOT NULL,
        date_created INTEGER NOT NULL,
        is_local INTEGER NOT NULL DEFAULT 0,
        sync_status TEXT NOT NULL DEFAULT 'synced',
        PRIMARY KEY (store_id, order_id, id)
      );`,

      `CREATE TABLE IF NOT EXISTS order_tags (
        store_id TEXT NOT NULL,
        order_id INTEGER NOT NULL,
        tag TEXT NOT NULL,
        PRIMARY KEY (store_id, order_id, tag)
      );`,

      `CREATE TABLE IF NOT EXISTS order_checklist (
        store_id TEXT NOT NULL,
        order_id INTEGER NOT NULL,
        items TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (store_id, order_id)
      );`,

      `CREATE TABLE IF NOT EXISTS checklist_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        label TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0
      );`,

      `CREATE TABLE IF NOT EXISTS products (
        store_id TEXT NOT NULL,
        id INTEGER NOT NULL,
        name TEXT NOT NULL,
        slug TEXT,
        sku TEXT,
        status TEXT,
        description TEXT,
        short_description TEXT,
        price TEXT,
        regular_price TEXT,
        sale_price TEXT,
        stock_status TEXT,
        stock_quantity INTEGER,
        manage_stock INTEGER NOT NULL DEFAULT 0,
        categories TEXT,
        images TEXT,
        variations TEXT,
        total_sales INTEGER NOT NULL DEFAULT 0,
        sync_status TEXT NOT NULL DEFAULT 'synced',
        synced_at INTEGER NOT NULL,
        PRIMARY KEY (store_id, id)
      );`,

      `CREATE TABLE IF NOT EXISTS customers (
        store_id TEXT NOT NULL,
        id INTEGER NOT NULL,
        name TEXT NOT NULL,
        email TEXT,
        phone TEXT,
        avatar_url TEXT,
        billing TEXT,
        shipping TEXT,
        orders_count INTEGER NOT NULL DEFAULT 0,
        total_spent TEXT NOT NULL DEFAULT '0',
        date_registered INTEGER,
        synced_at INTEGER NOT NULL,
        PRIMARY KEY (store_id, id)
      );`,

      `CREATE TABLE IF NOT EXISTS categories (
        store_id TEXT NOT NULL,
        id INTEGER NOT NULL,
        name TEXT NOT NULL,
        slug TEXT,
        parent_id INTEGER NOT NULL DEFAULT 0,
        count INTEGER NOT NULL DEFAULT 0,
        synced_at INTEGER NOT NULL,
        PRIMARY KEY (store_id, id)
      );`,

      `CREATE TABLE IF NOT EXISTS analytics_cache (
        store_id TEXT NOT NULL,
        period TEXT NOT NULL,
        data TEXT NOT NULL,
        computed_at INTEGER NOT NULL,
        PRIMARY KEY (store_id, period)
      );`,

      `CREATE TABLE IF NOT EXISTS sync_state (
        store_id TEXT NOT NULL,
        resource TEXT NOT NULL,
        last_sync INTEGER,
        cursor TEXT,
        status TEXT NOT NULL DEFAULT 'idle',
        last_error TEXT,
        PRIMARY KEY (store_id, resource)
      );`,

      `CREATE TABLE IF NOT EXISTS pending_ops (
        id TEXT PRIMARY KEY,
        store_id TEXT NOT NULL,
        resource TEXT NOT NULL,
        resource_id INTEGER NOT NULL,
        action TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );`,

      `CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );`,

      `CREATE TABLE IF NOT EXISTS search_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        store_id TEXT NOT NULL,
        query TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'orders',
        created_at INTEGER NOT NULL
      );`,

      `CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        store_id TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        type TEXT NOT NULL,
        order_id INTEGER,
        read INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );`,

      `CREATE TABLE IF NOT EXISTS courier_config (
        store_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        credential_ref TEXT,
        enabled INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (store_id, provider)
      );`,

      // Indexes
      `CREATE INDEX IF NOT EXISTS idx_orders_store_id ON orders(store_id, id);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_store_status ON orders(store_id, status);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_store_date ON orders(store_id, date_created DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_store_number ON orders(store_id, number);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_store_phone ON orders(store_id, customer_phone);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_store_email ON orders(store_id, customer_email);`,
      `CREATE INDEX IF NOT EXISTS idx_products_store_id ON products(store_id, id);`,
      `CREATE INDEX IF NOT EXISTS idx_products_store_sku ON products(store_id, sku);`,
      `CREATE INDEX IF NOT EXISTS idx_products_store_status ON products(store_id, status);`,
      `CREATE INDEX IF NOT EXISTS idx_customers_store_id ON customers(store_id, id);`,
      `CREATE INDEX IF NOT EXISTS idx_customers_store_email ON customers(store_id, email);`,
      `CREATE INDEX IF NOT EXISTS idx_notes_store_order ON order_notes(store_id, order_id);`,
      `CREATE INDEX IF NOT EXISTS idx_tags_store_order ON order_tags(store_id, order_id);`,
      `CREATE INDEX IF NOT EXISTS idx_pending_ops_status ON pending_ops(status, store_id);`,
      `CREATE INDEX IF NOT EXISTS idx_notifications_store ON notifications(store_id, created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_search_history_store ON search_history(store_id, scope, created_at DESC);`,

      // Seed default checklist template
      `INSERT OR IGNORE INTO checklist_templates (label, position) VALUES
        ('Confirm customer', 1),
        ('Verify phone number', 2),
        ('Check product & quantity', 3),
        ('Prepare parcel', 4),
        ('Dispatch / hand to courier', 5);`,
    ],
  },
  {
    // Keep every WooCommerce order field, including the untouched raw payload.
    version: 2,
    statements: [
      `ALTER TABLE orders ADD COLUMN raw TEXT;`,
      `ALTER TABLE orders ADD COLUMN parent_id INTEGER NOT NULL DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN order_key TEXT;`,
      `ALTER TABLE orders ADD COLUMN version TEXT;`,
      `ALTER TABLE orders ADD COLUMN created_via TEXT;`,
      `ALTER TABLE orders ADD COLUMN date_paid INTEGER;`,
      `ALTER TABLE orders ADD COLUMN date_completed INTEGER;`,
      `ALTER TABLE orders ADD COLUMN prices_include_tax INTEGER NOT NULL DEFAULT 0;`,
      `ALTER TABLE orders ADD COLUMN shipping_tax TEXT NOT NULL DEFAULT '0';`,
      `ALTER TABLE orders ADD COLUMN cart_tax TEXT NOT NULL DEFAULT '0';`,
      `ALTER TABLE orders ADD COLUMN fee_lines TEXT;`,
      `ALTER TABLE orders ADD COLUMN coupon_lines TEXT;`,
      `ALTER TABLE orders ADD COLUMN tax_lines TEXT;`,
      `ALTER TABLE orders ADD COLUMN refunds TEXT;`,
      `ALTER TABLE orders ADD COLUMN meta_data TEXT;`,
      `ALTER TABLE orders ADD COLUMN links TEXT;`,
      `ALTER TABLE orders ADD COLUMN customer_ip_address TEXT;`,
      `ALTER TABLE orders ADD COLUMN customer_user_agent TEXT;`,
    ],
  },
  {
    // Keep every WooCommerce customer field, including the untouched raw payload.
    version: 3,
    statements: [
      `ALTER TABLE customers ADD COLUMN raw TEXT;`,
      `ALTER TABLE customers ADD COLUMN username TEXT;`,
      `ALTER TABLE customers ADD COLUMN first_name TEXT;`,
      `ALTER TABLE customers ADD COLUMN last_name TEXT;`,
      `ALTER TABLE customers ADD COLUMN role TEXT;`,
      `ALTER TABLE customers ADD COLUMN date_modified INTEGER;`,
      `ALTER TABLE customers ADD COLUMN locale TEXT;`,
      `ALTER TABLE customers ADD COLUMN meta_data TEXT;`,
      `ALTER TABLE customers ADD COLUMN links TEXT;`,
    ],
  },
  {
    // Retire only the generated sample store. Real stores, queues and settings stay intact.
    // Keep the existing database identity so upgrading does not create an empty cache.
    version: 4,
    statements: [
      ...[
        'orders', 'order_notes', 'order_tags', 'order_checklist', 'products', 'customers',
        'categories', 'analytics_cache', 'sync_state', 'pending_ops', 'notifications',
        'search_history', 'courier_config',
      ].map(table => `DELETE FROM ${table} WHERE store_id IN (
        SELECT id FROM stores WHERE id = 'nextorder-demo' AND site_url = 'https://demo.nextorder.invalid'
      );`),
      `DELETE FROM settings WHERE key IN ('sync.lastResult.nextorder-demo', 'bridge.registration.nextorder-demo')
        AND EXISTS (SELECT 1 FROM stores WHERE id = 'nextorder-demo' AND site_url = 'https://demo.nextorder.invalid');`,
      `DELETE FROM stores WHERE id = 'nextorder-demo' AND site_url = 'https://demo.nextorder.invalid';`,
    ],
  },
  {
    // Additive indexes preserve cached data and keep list pages stable at equal timestamps.
    version: 5,
    statements: [
      `CREATE INDEX IF NOT EXISTS idx_orders_store_date_id ON orders(store_id, date_created DESC, id DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_store_status_date_id ON orders(store_id, status, date_created DESC, id DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_store_customer_date_id ON orders(store_id, customer_id, date_created DESC, id DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_orders_store_synced_modified ON orders(store_id, sync_status, date_modified DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_products_store_name ON products(store_id, name);`,
      `CREATE INDEX IF NOT EXISTS idx_customers_store_name ON customers(store_id, name);`,
    ],
  },
];
