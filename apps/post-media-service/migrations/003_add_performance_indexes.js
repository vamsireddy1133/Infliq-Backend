exports.up = async function up(knex) {
  await knex.schema.alterTable('posts', (t) => {
    t.index(['author_id', 'is_archived'], 'idx_posts_author_archived');
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('posts', (t) => {
    t.dropIndex(['author_id', 'is_archived'], 'idx_posts_author_archived');
  });
};
