exports.up = async function up(knex) {
  await knex.raw('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');

  await knex.schema.createTable('users', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.string('username', 40).notNullable().unique();
    t.string('email', 255).notNullable().unique();
    t.string('phone', 32).nullable().unique();
    t.string('password_hash', 255).notNullable();
    t.string('name', 120).notNullable().defaultTo('');
    t.text('bio').notNullable().defaultTo('');
    t.text('avatar').nullable();
    t.boolean('is_verified').notNullable().defaultTo(false);
    t.boolean('is_private').notNullable().defaultTo(false);
    t.string('role', 20).notNullable().defaultTo('user');
    t.string('account_status', 20).notNullable().defaultTo('active');
    t.timestamps(true, true);
  });

  await knex.schema.createTable('refresh_tokens', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    t.string('token_hash', 128).notNullable().unique();
    t.timestamp('expires_at').notNullable();
    t.boolean('revoked').notNullable().defaultTo(false);
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['user_id']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('refresh_tokens');
  await knex.schema.dropTableIfExists('users');
};
