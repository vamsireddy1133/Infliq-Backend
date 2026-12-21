exports.up = async function up(knex) {
  await knex.raw('CREATE EXTENSION IF NOT EXISTS "pgcrypto"');

  await knex.schema.createTable('media_assets', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('owner_id').notNullable();
    t.string('kind', 16).notNullable(); // image | video
    t.string('mime_type', 100).notNullable();
    t.bigInteger('size_bytes').notNullable().defaultTo(0);
    t.text('s3_key').notNullable();
    t.text('cdn_url').nullable();
    t.text('thumbnail_url').nullable();
    t.text('hls_url').nullable();
    t.string('status', 24).notNullable().defaultTo('pending_upload'); // pending_upload | processing | ready | failed
    t.timestamps(true, true);
    t.index(['owner_id', 'created_at']);
  });

  await knex.schema.createTable('posts', (t) => {
    t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    t.uuid('author_id').notNullable();
    t.string('type', 24).notNullable().defaultTo('post'); // post | short | story
    t.text('caption').notNullable().defaultTo('');
    t.jsonb('hashtags').notNullable().defaultTo('[]');
    t.jsonb('media_ids').notNullable().defaultTo('[]');
    t.string('visibility', 20).notNullable().defaultTo('public'); // public | followers | private
    t.string('status', 20).notNullable().defaultTo('published'); // published | removed | draft
    t.timestamps(true, true);
    t.index(['author_id', 'created_at']);
    t.index(['created_at']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('posts');
  await knex.schema.dropTableIfExists('media_assets');
};
