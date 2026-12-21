exports.up = async function up(knex) {
  await knex.raw('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');

  await knex.schema.createTable('payment_orders', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable();
    t.string('idempotency_key', 120).notNullable().unique();
    t.string('provider', 24).notNullable(); // razorpay | stripe
    t.string('provider_order_id', 128).nullable().unique();
    t.string('provider_payment_id', 128).nullable();
    t.bigInteger('amount_minor').notNullable(); // paise (INR) or cents (USD)
    t.string('currency', 8).notNullable().defaultTo('INR');
    t.string('purpose', 60).notNullable(); // creator_tip | subscription | boost | badge
    t.string('status', 24).notNullable().defaultTo('created'); // created | authorized | captured | failed | refunded
    t.jsonb('metadata').notNullable().defaultTo('{}');
    t.timestamps(true, true);
    t.index(['user_id', 'created_at']);
  });

  await knex.schema.createTable('payment_events', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('order_id').nullable().references('id').inTable('payment_orders').onDelete('SET NULL');
    t.string('provider', 24).notNullable();
    t.string('event_id', 128).notNullable().unique();
    t.string('event_type', 80).notNullable();
    t.jsonb('payload').notNullable();
    t.timestamp('received_at').notNullable().defaultTo(knex.fn.now());
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('payment_events');
  await knex.schema.dropTableIfExists('payment_orders');
};
