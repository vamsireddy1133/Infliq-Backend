exports.up = async function up(knex) {
  await knex.schema.alterTable('posts', (t) => {
    t.string('feed_channel', 32).notNullable().defaultTo('general'); // general | verified | global_pulse | ghost_note
    t.string('title', 200).notNullable().defaultTo(''); // Vision long-form video title
    t.string('category', 60).notNullable().defaultTo(''); // Design, Technology, Travel, Culture, etc.
    t.string('location', 140).notNullable().defaultTo(''); // Mobile Final Post "Add Location"
    t.jsonb('tagged_user_ids').notNullable().defaultTo('[]'); // Mobile Final Post "Tag People"
    t.jsonb('audio_track').nullable(); // Mobile "Select Audio" ({ id, title, artist, url })
    t.jsonb('filter_metadata').nullable(); // Mobile image/video filter & text overlay settings
    t.uuid('community_id').nullable(); // Community post association
    t.boolean('is_anonymous').notNullable().defaultTo(false); // Ghost Note anonymous flag
    t.timestamp('expires_at').nullable(); // 24h expiry for Stories / ephemeral Ghost Notes
    t.bigInteger('views_count').notNullable().defaultTo(0); // Vision / Shorts / Post views
    t.integer('duration_seconds').nullable(); // Video duration
    t.boolean('is_archived').notNullable().defaultTo(false); // Tools -> "Saved and archived content"

    t.index(['type', 'created_at']);
    t.index(['feed_channel', 'created_at']);
    t.index(['community_id', 'created_at']);
    t.index(['expires_at']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('posts', (t) => {
    t.dropColumns(
      'feed_channel',
      'title',
      'category',
      'location',
      'tagged_user_ids',
      'audio_track',
      'filter_metadata',
      'community_id',
      'is_anonymous',
      'expires_at',
      'views_count',
      'duration_seconds',
      'is_archived'
    );
  });
};
