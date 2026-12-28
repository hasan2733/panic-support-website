// EN+BN copy for the E2EE pilot (#331). Kept separate so
// Settings does not pull the crypto module into its chunk.
export const E2EE_COPY = {
  locked: {
    en: 'Your synced daily check-ins are locked. Unlock with your E2EE passphrase or recovery code to see them. Emergency help and 999 still work without unlocking.',
    bn: 'আপনার সিঙ্ক করা দৈনিক চেক-ইন লক করা আছে। দেখতে E2EE পাসফ্রেজ বা রিকভারি কোড দিয়ে আনলক করুন। আনলক না করলেও জরুরি সাহায্য ও 999 ব্যবহার করা যাবে।',
  },
  wrongSecret: {
    en: 'That passphrase/recovery code did not unlock this data. Nothing was changed. Check it and try again, or use your recovery code.',
    bn: 'ওই পাসফ্রেজ/রিকভারি কোডে এই তথ্য আনলক হয়নি। কিছুই বদলায়নি। যাচাই করে আবার চেষ্টা করুন, অথবা রিকভারি কোড ব্যবহার করুন।',
  },
  enableWarning: {
    en: 'Your synced daily check-in content will be encrypted on this device before it is saved. We cannot read it or reset your E2EE passphrase for you. If you lose both your passphrase and recovery code, this synced content cannot be recovered. Dates, record counts and timestamps stay visible as metadata. Emergency help and 999 will still work without unlocking.',
    bn: 'আপনার সিঙ্ক করা দৈনিক চেক-ইনের তথ্য সংরক্ষণের আগে এই ডিভাইসেই এনক্রিপ্ট করা হবে। আমরা তা পড়তে পারব না, আর আপনার E2EE পাসফ্রেজও রিসেট করে দিতে পারব না। পাসফ্রেজ ও রিকভারি কোড—দুটোই হারালে এই সিঙ্ক করা তথ্য আর ফিরে পাওয়া যাবে না। তারিখ, রেকর্ডের সংখ্যা ও সময় মেটাডেটা হিসেবে দেখা যাবে। আনলক না করলেও জরুরি সাহায্য ও 999 ব্যবহার করা যাবে।',
  },
} as const;
