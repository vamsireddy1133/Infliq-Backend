exports.up = async function (knex) {
  await knex.schema.createTable('post_views', (t) => {
    t.uuid('post_id').notNullable().references('id').inTable('posts').onDelete('CASCADE');
    t.uuid('viewer_id').notNullable();
    t.timestamp('viewed_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.primary(['post_id', 'viewer_id']);
    t.index(['post_id', 'viewed_at'], 'idx_post_views_post_viewed_at');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('post_views');
};
