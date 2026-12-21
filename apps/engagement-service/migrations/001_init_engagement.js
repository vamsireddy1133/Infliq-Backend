exports.up = async function up(knex) {
  await knex.raw('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');

  await knex.schema.createTable('post_likes', (t) => {
    t.uuid('post_id').notNullable();
    t.uuid('user_id').notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.primary(['post_id', 'user_id']);
    t.index(['post_id']);
  });

  await knex.schema.createTable('post_saves', (t) => {
    t.uuid('post_id').notNullable();
    t.uuid('user_id').notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.primary(['post_id', 'user_id']);
    t.index(['user_id', 'created_at']);
  });

  await knex.schema.createTable('comments', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('post_id').notNullable();
    t.uuid('author_id').notNullable();
    t.uuid('parent_id').nullable();
    t.text('body').notNullable();
    t.string('status', 20).notNullable().defaultTo('active');
    t.timestamps(true, true);
    t.index(['post_id', 'created_at']);
  });

  await knex.schema.createTable('content_reports', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('reporter_id').notNullable();
    t.string('target_type', 24).notNullable(); // post | comment | user
    t.uuid('target_id').notNullable();
    t.string('reason', 80).notNullable();
    t.text('details').notNullable().defaultTo('');
    t.string('status', 24).notNullable().defaultTo('open'); // open | resolved | dismissed
    t.timestamps(true, true);
    t.index(['status', 'created_at']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('content_reports');
  await knex.schema.dropTableIfExists('comments');
  await knex.schema.dropTableIfExists('post_saves');
  await knex.schema.dropTableIfExists('post_likes');
};
