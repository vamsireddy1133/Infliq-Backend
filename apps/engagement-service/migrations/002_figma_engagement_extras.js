exports.up = async function up(knex) {
  await knex.raw('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');

  await knex.schema.alterTable('comments', (t) => {
    t.integer('likes_count').notNullable().defaultTo(0);
    t.index(['parent_id']);
  });

  await knex.schema.createTable('comment_likes', (t) => {
    t.uuid('comment_id').notNullable().references('id').inTable('comments').onDelete('CASCADE');
    t.uuid('user_id').notNullable();
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.primary(['comment_id', 'user_id']);
  });

  await knex.schema.createTable('post_reactions', (t) => {
    t.uuid('post_id').notNullable();
    t.uuid('user_id').notNullable();
    t.string('reaction', 24).notNullable(); // like | love | fire | laugh | clap | wow
    t.timestamps(true, true);
    t.primary(['post_id', 'user_id']);
    t.index(['post_id', 'reaction']);
  });

  await knex.schema.createTable('post_shares', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('post_id').notNullable();
    t.uuid('user_id').notNullable();
    t.string('channel', 32).notNullable().defaultTo('in_app'); // in_app | copy_link | whatsapp | external
    t.jsonb('recipient_ids').notNullable().defaultTo('[]');
    t.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['post_id']);
    t.index(['user_id', 'created_at']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('post_shares');
  await knex.schema.dropTableIfExists('post_reactions');
  await knex.schema.dropTableIfExists('comment_likes');
  await knex.schema.alterTable('comments', (t) => {
    t.dropColumn('likes_count');
  });
};
