exports.up = async function up(knex) {
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS legal_policies (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      slug VARCHAR(80) UNIQUE NOT NULL,
      title VARCHAR(160) NOT NULL,
      subtitle VARCHAR(255) NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      version VARCHAR(32) NOT NULL DEFAULT '1.0',
      effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_published BOOLEAN NOT NULL DEFAULT TRUE,
      updated_by UUID NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS faq_items (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      question VARCHAR(255) NOT NULL,
      category VARCHAR(120) NOT NULL DEFAULT 'General',
      answer TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_published BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS help_topics (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      slug VARCHAR(80) UNIQUE NOT NULL,
      title VARCHAR(160) NOT NULL,
      description VARCHAR(300) NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_published BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS app_about_settings (
      key VARCHAR(40) PRIMARY KEY,
      headline VARCHAR(200) NOT NULL,
      description TEXT NOT NULL,
      support_email VARCHAR(160) NOT NULL DEFAULT 'support@infliq.app',
      website_url VARCHAR(255) NOT NULL DEFAULT 'https://infliq.in',
      web_version VARCHAR(32) NOT NULL DEFAULT 'V.01',
      mobile_version VARCHAR(32) NOT NULL DEFAULT '1.0.0',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  // Seed default 5 Legal / Policy Documents matching /settings -> About INFLIQ
  const policyCount = await knex('legal_policies').count('* as cnt').first();
  if (Number(policyCount?.cnt || 0) === 0) {
    await knex('legal_policies').insert([
      {
        slug: 'community-guidelines',
        title: 'Community Guidelines',
        subtitle: 'How we build a respectful and welcoming community',
        content:
          'Treat everyone on INFLIQ with respect. Harassment, hate speech, impersonation, spam, and non-consensual content are prohibited and may result in content removal or account suspension.',
        version: '1.0',
        sort_order: 1,
        is_published: true,
      },
      {
        slug: 'terms-of-use',
        title: 'Terms of Use',
        subtitle: 'The terms that apply when you use INFLIQ',
        content:
          'By using INFLIQ, you confirm you are at least 13 years old, own or have permission to share the media you upload, and agree to abide by our safety, copyright, and acceptable-use rules.',
        version: '1.0',
        sort_order: 2,
        is_published: true,
      },
      {
        slug: 'privacy-policy',
        title: 'Privacy Policy',
        subtitle: 'How your information is collected, used and protected',
        content:
          'INFLIQ collects only the account, profile, and content data needed to operate your feed, messaging, and live features. We encrypt credentials, never sell personal data, and provide full data export and deletion controls in Settings.',
        version: '1.0',
        sort_order: 3,
        is_published: true,
      },
      {
        slug: 'cookies-policy',
        title: 'Cookies and similar technologies',
        subtitle: 'Learn about cookies and manage your preferences',
        content:
          'Essential session storage keeps you signed in securely and remembers your theme and language preferences.',
        version: '1.0',
        sort_order: 4,
        is_published: true,
      },
      {
        slug: 'open-source-licenses',
        title: 'Open-source licenses',
        subtitle: 'Acknowledgments and third-party software licenses',
        content:
          'INFLIQ is built with React, React Native, Redux Toolkit, Node.js, PostgreSQL, Redis, Typesense, Tailwind CSS, i18next, and Lucide Icons under MIT / Apache-2.0 open-source licenses.',
        version: '1.0',
        sort_order: 5,
        is_published: true,
      },
    ]);
  }

  // Seed default 5 FAQs matching /settings -> FAQ
  const faqCount = await knex('faq_items').count('* as cnt').first();
  if (Number(faqCount?.cnt || 0) === 0) {
    await knex('faq_items').insert([
      {
        question: 'How do I make my account private?',
        category: 'Privacy settings',
        answer:
          "Go to Friends & Social and turn on Private account. Only followers you approve will be able to see your posts and stories. Your current followers won't be removed.",
        sort_order: 1,
        is_published: true,
      },
      {
        question: 'How do I reset my password?',
        category: 'Account access and recovery',
        answer:
          'Visit Password & Security inside Settings, enter your current password, choose a strong 8+ character replacement, and tap Update password.',
        sort_order: 2,
        is_published: true,
      },
      {
        question: 'How do I manage who can tag or mention me?',
        category: 'Privacy and social settings',
        answer:
          'Open Friends & Social -> Tags and mentions to choose everyone, people you follow, or manual approval before tags appear.',
        sort_order: 3,
        is_published: true,
      },
      {
        question: 'How can I report content or an account?',
        category: 'Safety and community guidelines',
        answer:
          'Tap the three-dot menu on any post, profile, or community and select Report. Our trust team reviews reports promptly.',
        sort_order: 4,
        is_published: true,
      },
      {
        question: 'Where can I download my information?',
        category: 'Your account data',
        answer:
          'Go to Tools -> Download your information to request a structured archive of your profile, posts, and messages.',
        sort_order: 5,
        is_published: true,
      },
    ]);
  }

  // Seed default 4 Help Topics matching /settings -> Help
  const helpCount = await knex('help_topics').count('* as cnt').first();
  if (Number(helpCount?.cnt || 0) === 0) {
    await knex('help_topics').insert([
      {
        slug: 'account-access',
        title: 'Account access',
        description: 'Login issues, password recovery and keeping your account secure.',
        content:
          'Use Settings > Password & Security to update your password, enable two-factor authentication, manage recovery codes, and sign out unrecognized devices.',
        sort_order: 1,
        is_published: true,
      },
      {
        slug: 'privacy-and-safety',
        title: 'Privacy and safety',
        description: 'Control your audience, report content and manage interactions.',
        content:
          'Use Settings > Friends & Social to switch to a private account, manage close friends, restrict or block accounts, and control tags and mentions.',
        sort_order: 2,
        is_published: true,
      },
      {
        slug: 'using-infliq',
        title: 'Using INFLIQ',
        description: 'Learn about posts, messages, profiles and community features.',
        content:
          'Share posts, 24-hour stories, shorts, vision videos, and ghost notes, or join communities tailored to your interests.',
        sort_order: 3,
        is_published: true,
      },
      {
        slug: 'your-information',
        title: 'Your information',
        description: 'Understand your data, permissions and account preferences.',
        content:
          'Export your data archive, review notification and accessibility preferences, or schedule account deactivation/deletion in Settings > Tools.',
        sort_order: 4,
        is_published: true,
      },
    ]);
  }

  // Seed default About INFLIQ record
  const aboutCount = await knex('app_about_settings').count('* as cnt').first();
  if (Number(aboutCount?.cnt || 0) === 0) {
    await knex('app_about_settings').insert({
      key: 'default',
      headline: 'A place to connect and create.',
      description:
        'Share what inspires you, discover new perspectives and connect with the communities that matter to you.',
      support_email: 'support@infliq.app',
      website_url: 'https://infliq.in',
      web_version: 'V.01',
      mobile_version: '1.0.0',
    });
  }
};

exports.down = async function down(knex) {
  await knex.raw(`
    DROP TABLE IF EXISTS app_about_settings;
    DROP TABLE IF EXISTS help_topics;
    DROP TABLE IF EXISTS faq_items;
    DROP TABLE IF EXISTS legal_policies;
  `);
};
