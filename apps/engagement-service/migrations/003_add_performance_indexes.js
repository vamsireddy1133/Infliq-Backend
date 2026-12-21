exports.up = async function up(knex) {
  await knex.schema.alterTable('post_likes', (t) => {
    t.index(['user_id', 'created_at'], 'idx_post_likes_user_created');
  });

  await knex.schema.alterTable('comments', (t) => {
    t.index(['author_id', 'created_at'], 'idx_comments_author_created');
    t.index(['post_id', 'likes_count'], 'idx_comments_post_likes');
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('comments', (t) => {
    t.dropIndex(['post_id', 'likes_count'], 'idx_comments_post_likes');
    t.dropIndex(['author_id', 'created_at'], 'idx_comments_author_created');
  });

  await knex.schema.alterTable('post_likes', (t) => {
    t.dropIndex(['user_id', 'created_at'], 'idx_post_likes_user_created');
  });
};
