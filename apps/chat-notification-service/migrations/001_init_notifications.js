exports.up = async function (knex) {
  await knex.schema.createTable('notifications', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable();
    t.uuid('actor_id').nullable();
    t.string('type', 48).notNullable(); // like | comment | reply | follow | follow_request | follow_accepted | system
    t.string('title', 160).notNullable().defaultTo('');
    t.text('body').notNullable().defaultTo('');
    t.string('target_type', 32).nullable(); // post | comment | user | story
    t.uuid('target_id').nullable();
    t.jsonb('data').notNullable().defaultTo('{}');
    t.boolean('is_read').notNullable().defaultTo(false);
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.index(['user_id', 'is_read', 'created_at'], 'idx_notifications_user_read_created');
    t.index(['user_id', 'created_at'], 'idx_notifications_user_created');
  });

  await knex.schema.createTable('device_tokens', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable();
    t.text('token').notNullable().unique();
    t.string('platform', 16).notNullable().defaultTo('android'); // android | ios | web
    t.string('device_name', 120).notNullable().defaultTo('');
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.index(['user_id'], 'idx_device_tokens_user');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('device_tokens');
  await knex.schema.dropTableIfExists('notifications');
};
