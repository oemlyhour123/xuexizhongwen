/**
 * Single source of truth for Zhongwen Studio's public legal documents.
 *
 * Consumed by:
 *  - scripts/generate-legal-pages.mjs -> static public/privacy.html & public/terms.html
 *    (crawlable, no-JS pages required for Google OAuth verification)
 *  - src/pages/LegalPage.tsx -> in-app fallback route shipped in the SPA bundle
 *
 * Keep this file free of runtime-only syntax so Node's native TypeScript
 * stripping can import it directly from the generator and test suite.
 */

export type LegalDocumentKind = 'privacy' | 'terms';

export interface LegalSection {
  id: string;
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
}

export interface LegalDocument {
  kind: LegalDocumentKind;
  title: string;
  shortLabel: string;
  metaDescription: string;
  effectiveDate: string;
  intro: string[];
  sections: LegalSection[];
}

export const SITE_ORIGIN = 'https://xuexizhongwen-gilt.vercel.app';
export const CONTACT_EMAIL = 'oemlyhour123@gmail.com';

export const LEGAL_PATHS: Record<LegalDocumentKind, string> = {
  privacy: '/privacy',
  terms: '/terms',
};

export const LEGAL_DOCUMENTS: Record<LegalDocumentKind, LegalDocument> = {
  privacy: {
    kind: 'privacy',
    title: 'Privacy Policy',
    shortLabel: 'Privacy Policy',
    metaDescription:
      'How Zhongwen Studio stores your study data locally, what is synced when you sign in with Google or email, and the choices you have.',
    effectiveDate: 'December 30, 2026',
    intro: [
      'Zhongwen Studio ("Zhongwen Studio", "the app", "we", "us") is a local-first Mandarin study application for Zhongwen Books 1–5, available at https://xuexizhongwen-gilt.vercel.app. It is an independent study tool and is not affiliated with or endorsed by Google or any textbook publisher.',
      'You can use Zhongwen Studio entirely in Guest Mode without creating an account. In Guest Mode, your study data stays in your browser on your device (IndexedDB, localStorage, and the offline app cache) and is never sent to us. Optional sign-in with Google or an email magic link enables multi-device cloud sync through Supabase.',
      'This Privacy Policy explains what information is stored on your device, what is collected when you choose to create an account, how that information is used, and the choices available to you.',
    ],
    sections: [
      {
        id: 'device-data',
        heading: 'Information stored on your device',
        paragraphs: [
          'Zhongwen Studio stores the following data locally in your browser so the app works offline:',
        ],
        bullets: [
          'Study progress: recognition and writing FSRS cards, prerequisite character status, review history, quiz attempts, flagged quiz items, and sentence-writing (造句) entries.',
          'App preferences and settings, including appearance, audio, review, writing, and accessibility options.',
          'Shadowing recordings and microphone clips, when you use the pronunciation recorder. These stay on your device unless you explicitly configure WebDAV backup or export them.',
          'Cached lesson assets, audio clips, character stroke data, and book cover images kept by the offline service worker.',
        ],
      },
      {
        id: 'account-data',
        heading: 'Information collected when you create an account',
        paragraphs: [
          'An account is optional. If you choose "Continue with Google", Google shares only the basic profile information you consent to: your Google account identifier, name, email address, and profile picture URL. We request only the openid, email, and profile scopes. Zhongwen Studio does not request access to Gmail, Google Drive, Google Contacts, Google Calendar, or any other Google service.',
          'If you choose email sign-in, we process your email address and the one-time sign-in link needed to authenticate you. Supabase Auth stores your account identifier, email address, and session tokens, and your browser stores the active session so you stay signed in.',
          'Zhongwen Studio\'s use and transfer to any other app of information received from Google APIs will adhere to Google API Services User Data Policy, including the Limited Use requirements. We do not use Google user data for advertising, profiling, or creditworthiness, and we do not sell it. No human reads your Google profile data except as necessary to operate the service, respond to your support request, protect against abuse, or comply with law.',
        ],
      },
      {
        id: 'cloud-sync',
        heading: 'Cloud sync data',
        paragraphs: [
          'When you are signed in and cloud sync is enabled, the following study data is stored in your private Supabase database rows, keyed to your user ID and protected by Row-Level Security so only your account can read or write them:',
        ],
        bullets: [
          'FSRS study cards for recognition and writing (study_records)',
          'Prerequisite character status (prereq_status)',
          'Review activity logs (review_logs)',
          'Sentence-writing (造句) entries, including deleted tombstones (zaoju_entries)',
          'Quiz attempts (quiz_attempts)',
          'Flagged quiz items (item_flags)',
          'Non-secret app settings (user_settings)',
        ],
      },
      {
        id: 'device-only',
        heading: 'Data that stays strictly device-local',
        paragraphs: ['The following are never uploaded by cloud sync or included in backups:'],
        bullets: [
          'Publisher textbook PDFs and other copyrighted source material you may import or view.',
          'Microphone and shadowing recordings (shadowingClips).',
          'Credential-bearing settings: aiApiKey, aiEndpoint, syncPassword, syncEndpoint, and syncUsername. These are stripped before syncing and before creating exports.',
          'Your owner-scoped active book and navigation preference, which is stored per device.',
        ],
      },
      {
        id: 'optional-services',
        heading: 'Optional third-party features you choose to use',
        bullets: [
          'AI Coach: if you configure your own AI endpoint and API key, your writing prompt is sent directly from your browser to the endpoint you chose. Your key stays on your device.',
          'WebDAV sync and backup: if you configure a WebDAV server, your encrypted backup is sent directly from your browser to that server.',
          'Pronunciation audio: requested text may be sent to the app\'s /api/tts endpoint or loaded from its audio CDN to synthesize speech. No account identity is attached to these requests. The endpoint uses Microsoft Edge TTS or a Speech service configured by the operator.',
          'Google Fonts: display fonts are loaded from Google Fonts, which receives your IP address and standard browser request metadata in order to serve the font files.',
          'Browser speech services: if the app falls back to the Web Speech API, your browser or operating system may use its own voice service to speak the text.',
        ],
      },
      {
        id: 'use',
        heading: 'How information is used',
        paragraphs: [
          'Information is used only to operate, maintain, and secure Zhongwen Studio: authenticating you, syncing your study data across devices you sign in on, showing your own progress and statistics, responding to support or privacy requests, preventing abuse, and complying with legal obligations.',
          'Zhongwen Studio does not display advertising, does not use third-party analytics or tracking pixels, does not build advertising profiles, and does not sell, rent, or share personal information for marketing purposes.',
        ],
      },
      {
        id: 'processors',
        heading: 'Service providers',
        paragraphs: [
          'When you use optional account features, your information is processed by: Supabase (authentication and database hosting), Vercel (application hosting, CDN, and optional audio/Blob delivery), Google (Google Sign-In and Google Fonts), and, when configured by the operator, a speech synthesis provider. These providers process data on our behalf or as independent controllers under their own terms and privacy policies. Data may be processed in the United States or other countries where these providers operate.',
        ],
      },
      {
        id: 'security-retention',
        heading: 'Security and retention',
        paragraphs: [
          'Cloud data is transmitted over HTTPS/TLS and isolated per user with Row-Level Security; account secrets such as API keys and WebDAV passwords never leave your device. No method of transmission or storage is completely secure, so we cannot guarantee absolute security.',
          'Cloud data is retained while your account remains active. You can request deletion of your account and cloud data at any time using the contact address below. Guest Mode data remains on your device until you clear the app\'s site data in your browser.',
        ],
      },
      {
        id: 'choices',
        heading: 'Your choices and rights',
        bullets: [
          'Use Guest Mode at any time without creating an account.',
          'Sign in or out, and unlink a Google identity from Settings → Account & Study Data. For safety, unlinking is blocked if it would leave the account without a usable sign-in method.',
          'Export an encrypted backup of your study data from Settings.',
          'Clear local data by clearing this site\'s storage in your browser.',
          'Request access to, correction of, export of, or deletion of your account and cloud data by emailing oemlyhour123@gmail.com. We may need to verify your identity before acting on a request.',
        ],
      },
      {
        id: 'children',
        heading: "Children's privacy",
        paragraphs: [
          'Zhongwen Studio is not directed to children under 13 (or the minimum age required in your country). We do not knowingly collect personal information from children under that age. If you believe a child has created an account, please contact us and we will delete it.',
        ],
      },
      {
        id: 'changes',
        heading: 'Changes to this policy',
        paragraphs: [
          'We may update this Privacy Policy as the app changes. The updated version will be posted on this page with a new effective date. Material changes will be highlighted in the app when practical. Continued use of the app after an update means you accept the revised policy.',
        ],
      },
      {
        id: 'contact',
        heading: 'Contact',
        paragraphs: [
          'Questions or requests about this Privacy Policy or your data can be sent to oemlyhour123@gmail.com with the subject line "Privacy".',
        ],
      },
    ],
  },
  terms: {
    kind: 'terms',
    title: 'Terms of Service',
    shortLabel: 'Terms of Service',
    metaDescription:
      'The terms that govern your use of Zhongwen Studio, including Guest Mode, optional accounts, acceptable use, and educational content disclaimers.',
    effectiveDate: 'December 30, 2026',
    intro: [
      'These Terms of Service ("Terms") govern your access to and use of Zhongwen Studio, a local-first Mandarin study application for Zhongwen Books 1–5 available at https://xuexizhongwen-gilt.vercel.app (the "Service"). Zhongwen Studio is an independent study tool and is not affiliated with or endorsed by Google or any textbook publisher.',
      'By using the Service, you agree to these Terms and to our Privacy Policy. If you do not agree, please do not use the Service.',
    ],
    sections: [
      {
        id: 'eligibility',
        heading: 'Eligibility',
        paragraphs: [
          'You must be at least 13 years old (or the minimum age required in your country) to create an account. If you are under the age of majority where you live, you may use the Service only with the involvement and consent of a parent or legal guardian.',
        ],
      },
      {
        id: 'service',
        heading: 'The Service',
        paragraphs: [
          'Zhongwen Studio provides a guest-first study workspace that works offline on your device. Optional accounts (Google sign-in or email magic link) add multi-device cloud sync, and optional features such as AI Coach feedback, WebDAV backup, placement diagnostics, and pronunciation audio are provided as part of the study experience. The Service is provided free of charge and may be modified, suspended, or discontinued at any time.',
        ],
      },
      {
        id: 'accounts',
        heading: 'Accounts and security',
        paragraphs: [
          'If you create an account, you agree to provide accurate information and to keep your Google account or email sign-in secure. You are responsible for activity that occurs under your account. Notify us promptly at oemlyhour123@gmail.com if you believe your account has been accessed without authorization. Use of Google Sign-In is also subject to Google\'s own terms and policies.',
        ],
      },
      {
        id: 'your-content',
        heading: 'Your content',
        paragraphs: [
          'Your study records, notes, sentence-writing entries, and other content you create remain yours. You grant us a limited license to host, process, and transmit that content solely as needed to operate the Service for you (for example, syncing your data across your devices when you enable cloud sync).',
          'You are responsible for the content you enter or import, and you must have the rights to any material you upload. Textbook content, audio, and other published material belong to their respective rights holders; you may use them only as permitted by the rights you hold.',
        ],
      },
      {
        id: 'acceptable-use',
        heading: 'Acceptable use',
        paragraphs: ['You agree not to:'],
        bullets: [
          'Use the Service for unlawful, harmful, or infringing purposes.',
          'Attempt to access another user\'s account or data, or probe, bypass, or defeat authentication, Row-Level Security, or other security controls.',
          'Scrape, overload, disrupt, or interfere with the Service or its service providers, or use automated requests that degrade performance for others.',
          'Upload malware or use the Service to distribute spam or malicious content.',
          'Resell, sublicense, or commercially exploit the Service without written permission.',
        ],
      },
      {
        id: 'third-party',
        heading: 'Third-party services',
        paragraphs: [
          'The Service relies on third-party providers such as Google, Supabase, Vercel, and optional endpoints you configure (AI Coach, WebDAV, or speech synthesis). Your use of those features may be subject to the third party\'s own terms and privacy practices. Links to external sites are provided for convenience and do not imply endorsement.',
        ],
      },
      {
        id: 'intellectual-property',
        heading: 'Intellectual property',
        paragraphs: [
          'The Service\'s software, design, curated lesson content, and original study material are owned by Zhongwen Studio or its licensors and are provided to you for personal, non-commercial study. Textbook names, marks, and publisher content remain the property of their respective owners.',
        ],
      },
      {
        id: 'educational-content',
        heading: 'Educational content disclaimer',
        paragraphs: [
          'Language, grammar, pinyin, translation, and quiz content is provided for learning purposes only. Despite careful preparation, the Service may contain errors or omissions, and automated grading or AI feedback may be imperfect. Verify important information independently and do not rely on the Service as your only source for exams, travel, or professional communication.',
        ],
      },
      {
        id: 'availability',
        heading: 'Availability and data retention',
        paragraphs: [
          'The Service is provided on an "as available" basis. We do not guarantee uptime, that any particular feature will remain available, or that cloud data will never be lost. Cloud sync is a convenience, not a backup service; export periodic backups from Settings for important study data.',
        ],
      },
      {
        id: 'termination',
        heading: 'Termination',
        paragraphs: [
          'You may stop using the Service at any time, clear local data in your browser, and request deletion of your account and cloud data. We may suspend or terminate access if you violate these Terms or if necessary to protect the Service or other users.',
        ],
      },
      {
        id: 'disclaimers',
        heading: 'Disclaimers and limitation of liability',
        paragraphs: [
          'To the maximum extent permitted by law, the Service is provided "as is" and "as available" without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, and non-infringement.',
          'To the maximum extent permitted by law, Zhongwen Studio and its operator will not be liable for indirect, incidental, special, consequential, or punitive damages, or for loss of data, progress, or profits arising from your use of the Service. Because the Service is free, the total aggregate liability of the operator for any claim relating to the Service will not exceed the greater of the amount you paid us (US $0) or the minimum amount required by applicable law. Nothing in these Terms excludes liability that cannot be excluded by law.',
        ],
      },
      {
        id: 'governing-law',
        heading: 'Governing law',
        paragraphs: [
          'These Terms are governed by the laws of the jurisdiction where the operator of Zhongwen Studio is based, without regard to conflict-of-law principles. Before filing a formal claim, please contact us so we can try to resolve the issue informally.',
        ],
      },
      {
        id: 'changes',
        heading: 'Changes to these Terms',
        paragraphs: [
          'We may update these Terms from time to time. Changes will be posted on this page with a new effective date. Continued use of the Service after an update means you accept the revised Terms.',
        ],
      },
      {
        id: 'contact',
        heading: 'Contact',
        paragraphs: [
          'Questions about these Terms can be sent to oemlyhour123@gmail.com with the subject line "Terms".',
        ],
      },
    ],
  },
};

/**
 * Maps a URL pathname to a legal document kind, tolerating trailing slashes
 * and the raw .html static filenames.
 */
export function getLegalDocumentKind(pathname: string): LegalDocumentKind | null {
  const normalized = pathname
    .replace(/\/+$/, '')
    .replace(/\.html$/i, '')
    .toLowerCase();
  if (normalized === '/privacy') return 'privacy';
  if (normalized === '/terms') return 'terms';
  return null;
}
