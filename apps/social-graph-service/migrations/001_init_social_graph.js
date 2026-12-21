exports.up = async function up(knex) {
  await knex.schema.createTable('follows', (t) => {
    t.uuid('follower_id').notNullable();
    t.uuid('following_id').notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.primary(['follower_id', 'following_id']);
    t.index(['following_id', 'created_at']);
  });

  await knex.schema.createTable('blocks', (t) => {
    t.uuid('blocker_id').notNullable();
    t.uuid('blocked_id').notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.primary(['blocker_id', 'blocked_id']);
  });

  await knex.schema.createTable('mutes', (t) => {
    t.uuid('muter_id').notNullable();
    t.uuid('muted_id').notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.primary(['muter_id', 'muted_id']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('mutes');
  await knex.schema.dropTableIfExists('blocks');
  await knex.schema.dropTableIfExists('follows');
};
