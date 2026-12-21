exports.up = async function up(knex) {
  await knex.schema.alterTable('follow_requests', (t) => {
    t.index(['requester_id', 'status'], 'idx_follow_requests_requester_status');
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('follow_requests', (t) => {
    t.dropIndex(['requester_id', 'status'], 'idx_follow_requests_requester_status');
  });
};
