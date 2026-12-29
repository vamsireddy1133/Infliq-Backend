exports.up = async function up(knex) {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS app_config (
      key VARCHAR(40) PRIMARY KEY,
      maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
      maintenance_message VARCHAR(500) NOT NULL DEFAULT 'INFLIQ is undergoing scheduled maintenance. Please check back shortly.',
      android_min_version VARCHAR(32) NOT NULL DEFAULT '1.0.0',
      android_latest_version VARCHAR(32) NOT NULL DEFAULT '1.0.0',
      ios_min_version VARCHAR(32) NOT NULL DEFAULT '1.0.0',
      ios_latest_version VARCHAR(32) NOT NULL DEFAULT '1.0.0',
      play_store_url VARCHAR(255) NOT NULL DEFAULT '',
      app_store_url VARCHAR(255) NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS app_banners (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title VARCHAR(160) NOT NULL,
      message VARCHAR(500) NOT NULL DEFAULT '',
      cta_label VARCHAR(60) NOT NULL DEFAULT '',
      cta_url VARCHAR(255) NOT NULL DEFAULT '',
      platform VARCHAR(12) NOT NULL DEFAULT 'all',
      severity VARCHAR(12) NOT NULL DEFAULT 'info',
      is_dismissible BOOLEAN NOT NULL DEFAULT TRUE,
      starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ends_at TIMESTAMPTZ NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const cfg = await knex('app_config').count('* as cnt').first();
  if (Number(cfg?.cnt || 0) === 0) {
    await knex('app_config').insert({ key: 'default' });
  }

  const extraPolicies = [
    {
      slug: 'child-safety-policy',
      title: 'Child Safety Standards',
      subtitle: 'Our zero-tolerance policy on child sexual abuse and exploitation (CSAE)',
      content:
        'INFLIQ has zero tolerance for child sexual abuse and exploitation (CSAE) and child sexual abuse material (CSAM).\n\n' +
        'What is prohibited: any content that sexualises minors, solicits or grooms minors, or depicts the abuse or exploitation of a child. Accounts that violate this policy are removed immediately and reported to the relevant authorities and child-protection bodies as required by law.\n\n' +
        'Minimum age: INFLIQ is intended for users aged 13 and above. Accounts found to belong to children under 13 are removed.\n\n' +
        'How to report: use the in-app Report option on any post, story, comment, profile or community and choose the Child safety reason. Reports are reviewed with the highest priority.\n\n' +
        'Contact: our child-safety contact is safety@infliq.app. Law-enforcement and child-protection agencies may contact us at this address.',
      sort_order: 6,
    },
    {
      slug: 'account-deletion-policy',
      title: 'Account & Data Deletion Policy',
      subtitle: 'How to delete your INFLIQ account and what happens to your data',
      content:
        'You can delete your INFLIQ account at any time.\n\n' +
        'In the app or website: open Settings > Tools > Account management > Delete account and confirm with your password or OTP.\n\n' +
        'Without the app: visit the account deletion page of this site or email support@infliq.app from your registered email address or phone number.\n\n' +
        'What happens next: your account is scheduled for deletion with a 30-day grace period. Logging back in during this period cancels the deletion. After the grace period your profile, posts, stories, messages and personal details are permanently deleted or anonymised.\n\n' +
        'Data we may retain: records we are legally required to keep (for example payment and invoice records) and anonymised safety logs are retained only for the period required by law.',
      sort_order: 7,
    },
    {
      slug: 'copyright-dmca-policy',
      title: 'Copyright & DMCA Policy',
      subtitle: 'How to report content that infringes your copyright',
      content:
        'INFLIQ respects intellectual property rights and expects its users to do the same. Only upload content you own or have permission to share.\n\n' +
        'To report infringement, email copyright@infliq.app with: your contact details, a description of the copyrighted work, the link to the infringing content, a statement that you act in good faith, and a statement that the information is accurate and that you are the owner or authorised to act for the owner.\n\n' +
        'We remove infringing content on valid notice and may terminate repeat infringers. Users may submit a counter-notice if they believe content was removed in error.',
      sort_order: 8,
    },
    {
      slug: 'refund-policy',
      title: 'Refund & Subscription Policy',
      subtitle: 'Billing, cancellations and refunds for paid INFLIQ plans',
      content:
        'Paid plans (such as Creator Pro, Brand Studio and Enterprise) are billed monthly in advance and renew automatically until cancelled.\n\n' +
        'Cancellation: you can cancel at any time from your account settings; access continues until the end of the paid period.\n\n' +
        'Refunds: refund requests made within 7 days of a first-time purchase are reviewed case by case. Renewals and partially used periods are generally not refundable unless required by law. Contact support@infliq.app with your invoice number.',
      sort_order: 9,
    },
  ];

  for (const p of extraPolicies) {
    const exists = await knex('legal_policies').where({ slug: p.slug }).first();
    if (!exists) {
      await knex('legal_policies').insert({ ...p, version: '1.0', is_published: true });
    }
  }
};

exports.down = async function down(knex) {
  await knex('legal_policies').whereIn('slug', [
    'child-safety-policy',
    'account-deletion-policy',
    'copyright-dmca-policy',
    'refund-policy',
  ]).del();
  await knex.raw('DROP TABLE IF EXISTS app_banners; DROP TABLE IF EXISTS app_config;');
};
