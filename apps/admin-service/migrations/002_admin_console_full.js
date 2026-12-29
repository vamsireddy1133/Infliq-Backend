exports.up = async function up(knex) {
  await knex.raw(`
    ALTER TABLE admin_users
      ADD COLUMN IF NOT EXISTS workspace VARCHAR(120) NOT NULL DEFAULT 'INFLIQ Global',
      ADD COLUMN IF NOT EXISTS location VARCHAR(120) NOT NULL DEFAULT 'Hyderabad, IN',
      ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ NULL;

    CREATE TABLE IF NOT EXISTS admin_notifications (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title VARCHAR(160) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category VARCHAR(48) NOT NULL DEFAULT 'system',
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS admin_feature_flags (
      key VARCHAR(80) PRIMARY KEY,
      label VARCHAR(160) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS admin_subscription_plans (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      slug VARCHAR(60) UNIQUE NOT NULL,
      name VARCHAR(100) NOT NULL,
      price_monthly INTEGER NOT NULL DEFAULT 0,
      currency VARCHAR(8) NOT NULL DEFAULT 'USD',
      is_popular BOOLEAN NOT NULL DEFAULT FALSE,
      subscribers_count INTEGER NOT NULL DEFAULT 0,
      features JSONB NOT NULL DEFAULT '[]'::jsonb,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS admin_invoices (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      invoice_code VARCHAR(32) UNIQUE NOT NULL,
      customer_name VARCHAR(160) NOT NULL,
      customer_email VARCHAR(200) NOT NULL DEFAULT '',
      plan_name VARCHAR(100) NOT NULL,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      currency VARCHAR(8) NOT NULL DEFAULT 'USD',
      status VARCHAR(24) NOT NULL DEFAULT 'paid',
      issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS admin_live_streams (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      stream_code VARCHAR(32) UNIQUE NOT NULL,
      title VARCHAR(200) NOT NULL,
      host_name VARCHAR(160) NOT NULL,
      status VARCHAR(24) NOT NULL DEFAULT 'live',
      viewers_count INTEGER NOT NULL DEFAULT 0,
      bitrate VARCHAR(32) NOT NULL DEFAULT '6.2 Mbps',
      edge_region VARCHAR(48) NOT NULL DEFAULT 'ap-south',
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ended_at TIMESTAMPTZ NULL
    );

    CREATE TABLE IF NOT EXISTS admin_entity_overrides (
      entity_type VARCHAR(40) NOT NULL,
      entity_id VARCHAR(120) NOT NULL,
      status VARCHAR(40) NULL,
      is_featured BOOLEAN NOT NULL DEFAULT FALSE,
      is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
      is_verified BOOLEAN NOT NULL DEFAULT FALSE,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (entity_type, entity_id)
    );
  `);

  // Seed default 5 Platform Feature Flags
  const flagCount = await knex('admin_feature_flags').count('* as cnt').first();
  if (Number(flagCount?.cnt || 0) === 0) {
    await knex('admin_feature_flags').insert([
      { key: 'ai_recommendation_engine', label: 'AI Recommendation Engine', description: 'Personalized Feed & Shorts ranking via TensorFlow.js & edge embeddings', enabled: true },
      { key: 'livekit_ultra_low_latency', label: 'LiveKit Ultra-Low Latency', description: 'Sub-300ms WebRTC live broadcasting for verified creators', enabled: true },
      { key: 'global_pulse_geo_map', label: 'Global Pulse Geo-Map', description: 'Interactive city event pins and trending hashtag heatmaps', enabled: true },
      { key: 'automated_ai_content_guard', label: 'Automated AI Content Guard', description: 'Pre-publish NSFW & spam screening on Stories and Buzz', enabled: true },
      { key: 'instant_creator_payouts', label: 'Instant Creator Payouts', description: 'Same-day creator revenue settlements for Creator Pro+ tiers', enabled: false },
    ]);
  }

  // Seed default 4 Subscription Plans
  const planCount = await knex('admin_subscription_plans').count('* as cnt').first();
  if (Number(planCount?.cnt || 0) === 0) {
    await knex('admin_subscription_plans').insert([
      { slug: 'starter', name: 'Starter', price_monthly: 0, is_popular: false, subscribers_count: 42100, features: JSON.stringify(['Standard Feed & Stories', 'Up to 60s Shorts', 'Community Access']) },
      { slug: 'creator_pro', name: 'Creator Pro', price_monthly: 29, is_popular: true, subscribers_count: 16840, features: JSON.stringify(['Verified Badge Eligibility', '4K Vision Uploads', 'Creator Insights & Analytics', 'Scheduled Posts']) },
      { slug: 'brand_studio', name: 'Brand Studio', price_monthly: 99, is_popular: false, subscribers_count: 4320, features: JSON.stringify(['Multi-Admin Workspace', 'Promoted Pulse Events', 'Priority Moderation', 'API Access']) },
      { slug: 'enterprise', name: 'Enterprise', price_monthly: 299, is_popular: false, subscribers_count: 1260, features: JSON.stringify(['Dedicated Edge LiveKit', 'Custom SLA & SSO', 'Instant Creator Payouts', '24/7 Account Manager']) },
    ]);
  }

  // Seed initial Invoices, Notifications & Live Streams monitor entries if empty
  const invCount = await knex('admin_invoices').count('* as cnt').first();
  if (Number(invCount?.cnt || 0) === 0) {
    await knex('admin_invoices').insert([
      { invoice_code: '#INF2540', customer_name: 'Aanya Sharma', customer_email: 'aanya@infliq.app', plan_name: 'Creator Pro', amount_cents: 2900, status: 'paid' },
      { invoice_code: '#INF2541', customer_name: 'Quantum Builders Studio', customer_email: 'billing@quantum.io', plan_name: 'Enterprise', amount_cents: 29900, status: 'paid' },
      { invoice_code: '#INF2542', customer_name: 'Kabir Mehta', customer_email: 'kabir@infliq.app', plan_name: 'Brand Studio', amount_cents: 9900, status: 'pending' },
      { invoice_code: '#INF2543', customer_name: 'Maya Patel', customer_email: 'maya@infliq.app', plan_name: 'Creator Pro', amount_cents: 2900, status: 'refund' },
    ]);
  }

  const notifCount = await knex('admin_notifications').count('* as cnt').first();
  if (Number(notifCount?.cnt || 0) === 0) {
    await knex('admin_notifications').insert([
      { title: 'Creator Verification Request', description: 'New verified badge application awaiting review.', category: 'verification' },
      { title: 'Enterprise Plan Renewal', description: 'Quantum Builders Studio renewed Enterprise tier ($299/mo).', category: 'billing' },
      { title: 'AI Guard Alert', description: 'Automated content screening active on Stories and Buzz.', category: 'moderation' },
    ]);
  }

  const streamCount = await knex('admin_live_streams').count('* as cnt').first();
  if (Number(streamCount?.cnt || 0) === 0) {
    await knex('admin_live_streams').insert([
      { stream_code: 'LIV-881', title: 'INFLIQ Creator Townhall — Hyderabad', host_name: 'Vamsi Reddy', status: 'live', viewers_count: 1240, bitrate: '6.2 Mbps', edge_region: 'ap-south' },
      { stream_code: 'LIV-882', title: 'Spatial Filmmaking Live Q&A', host_name: 'Aanya Sharma', status: 'live', viewers_count: 845, bitrate: '5.8 Mbps', edge_region: 'eu-central' },
      { stream_code: 'LIV-880', title: 'Mumbai Monsoon Acoustic Session', host_name: 'Kabir Mehta', status: 'ended', viewers_count: 0, bitrate: '—', edge_region: 'ap-south' },
    ]);
  }
};

exports.down = async function down(knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS admin_entity_overrides;
    DROP TABLE IF EXISTS admin_live_streams;
    DROP TABLE IF EXISTS admin_invoices;
    DROP TABLE IF EXISTS admin_subscription_plans;
    DROP TABLE IF EXISTS admin_feature_flags;
    DROP TABLE IF EXISTS admin_notifications;
  `);
};
