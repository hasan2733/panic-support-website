/**
 * Everything the offline guide can say, in English, Bangla script and
 * romanized Bangla.
 *
 * Each script has more than one wording, so the same step does not repeat
 * itself. Keep every wording unique: the guide recognises its own earlier
 * replies by their text (see localCbtCoach.ts), so it has nothing to store.
 *
 * Copy rules: calm and plain, one question at a time, no diagnosis or medical
 * advice, no religious text, and never sound like a person or a therapist.
 */

/** English, Bangla script, romanized Bangla. */
export type GuideLang = 'en' | 'bn' | 'rb';
type Copy = Record<GuideLang, string>;

/**
 * 999 — the Bangladesh national emergency number — always comes first.
 * Kaan Pete Roi is not open 24/7 and may cost a normal call, so give its hours
 * and never call it free.
 */
export const CRISIS_REPLY: Copy = {
  en: [
    'Thank you for speaking honestly about how heavy things feel right now. You deserve immediate, real-world care and support.',
    '',
    'Please reach out right now:',
    '• Call 999 first — the Bangladesh national emergency number, free and open 24/7.',
    '• To talk to someone, Kaan Pete Roi: 09612-119911 (daily 3pm–3am, not 24/7; a normal call charge may apply). In immediate danger, call 999 first.',
    '• Contact a trusted relative or friend (you can use the "Reach someone" button at the top).',
    '• If you are near a clinic or hospital, ask someone to go with you or open Nearby Hospitals.',
    '',
    'You do not have to carry this moment alone. Can you tap one person to call or message right now?',
    '',
    'This chat is a self-help companion, not a therapist, doctor, or emergency service. It cannot diagnose or treat you, and it does not replace professional or emergency care.',
  ].join('\n'),
  bn: [
    'এত কষ্টের কথা খুলে বলার জন্য ধন্যবাদ। আপনার এখনই বাস্তব সাহায্য দরকার।',
    '',
    'অনুগ্রহ করে এখনই যোগাযোগ করুন:',
    '• প্রথমে 999 নম্বরে কল করুন — এটি বাংলাদেশের জাতীয় জরুরি নম্বর, ফ্রি এবং ২৪ ঘণ্টা খোলা।',
    '• কথা বলার জন্য কান পেতে রই: 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা, ২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)। জরুরি বিপদে আগে 999 নম্বরে কল করুন।',
    '• বিশ্বস্ত কোনো আত্মীয় বা বন্ধুকে কল বা মেসেজ করুন (ওপরে "কারো কাছে পৌঁছান" বোতামটি ব্যবহার করতে পারেন)।',
    '• কাছের হাসপাতালের জরুরি বিভাগে যান, বা কাউকে সঙ্গে যেতে বলুন। "কাছের হাসপাতাল" পেজটিও খুলতে পারেন।',
    '',
    'এই মুহূর্তটা একা সামলাতে হবে না। এখনই একজনকে কল বা মেসেজ করতে পারবেন?',
    '',
    'এই চ্যাটটি একটি সেলফ-হেল্প সঙ্গী, কোনো থেরাপিস্ট, ডাক্তার বা জরুরি সেবা নয়। এটি রোগ নির্ণয় বা চিকিৎসা করতে পারে না, আর পেশাদার বা জরুরি যত্নের বিকল্প নয়।',
  ].join('\n'),
  rb: [
    'Eto koshter kotha khule bolar jonno dhonnobad. Apnar ekhoni bastob shahajjo dorkar.',
    '',
    'Onugroho kore ekhoni jogajog korun:',
    '• Prothome 999 number-e call korun — eta Bangladesh-er jatiyo joruri number, free ebong 24 ghonta khola.',
    '• Kotha bolar jonno Kaan Pete Roi: 09612-119911 (protidin bikel 3ta–raat 3ta, 24 ghonta noy; shadharon call charge lagte pare). Joruri bipode age 999 number-e call korun.',
    '• Bishwasto kono attiyo ba bondhuke call ba message korun (opore "Reach someone" button-ti bebohar korte paren).',
    '• Kacher hospital-er joruri bibhage jan, ba kauke shonge jete bolun. "Nearby Hospitals" page-tio khulte paren.',
    '',
    'Ei muhurto-ta eka shamlate hobe na. Ekhoni ekjonke call ba message korte parben?',
    '',
    'Ei chat-ti ekti self-help songi, kono therapist, doctor ba joruri seba noy. Eti rog nirnoy ba chikitsa korte pare na, ar peshadar ba joruri jotner bikolpo noy.',
  ].join('\n'),
};

export const SCRIPTS = {
  // ------------------------------------------- After a crisis message
  'care.ask': [
    {
      en: 'Your safety comes first right now, before anything else.\n\n999 is free and open all day and night. To talk to someone, there is also Kaan Pete Roi: 09612-119911 (daily 3pm–3am, not 24/7; a normal call charge may apply).\n\nIs there someone with you, or someone you can call right now?',
      bn: 'এই মুহূর্তে আপনার নিরাপত্তাই সবচেয়ে গুরুত্বপূর্ণ।\n\n999 দিনরাত খোলা, কল করতে টাকা লাগে না। কথা বলার জন্য কান পেতে রই-ও আছে: 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা, ২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)।\n\nআপনার সঙ্গে কি কেউ আছেন, বা এখনই কল করার মতো কেউ আছেন?',
      rb: 'Ei muhurte apnar nirapottai shobcheye guruttopurno.\n\n999 din-raat khola, call korte taka lage na. Kotha bolar jonno Kaan Pete Roi-o ache: 09612-119911 (protidin bikel 3ta–raat 3ta, 24 ghonta noy; shadharon call charge lagte pare).\n\nApnar shathe ki keu achen, ba ekhoni call korar moto keu achen?',
    },
  ],
  'care.yes': [
    {
      en: 'That is a strong step. Please stay close to that person, and let them know how heavy it has been. You can simply say: "I am not okay, please stay with me."\n\nIf it gets worse, call 999 straight away. When you feel ready, you can tell me what feels heaviest.',
      bn: 'এটা অনেক সাহসের কাজ। ওই মানুষটির কাছাকাছি থাকুন, আর কতটা কষ্ট হচ্ছে তা জানান। শুধু এটুকু বললেই হবে: "আমি ভালো নেই, একটু আমার সঙ্গে থাকো।"\n\nকষ্ট বাড়লে সঙ্গে সঙ্গে 999 নম্বরে কল করুন। যখন ইচ্ছা হবে, আমাকে বলতে পারেন কোনটা সবচেয়ে ভারী লাগছে।',
      rb: 'Eta onek shahosher kaj. Oi manushtir kachhakachhi thakun, ar kotota koshto hocche ta janan. Shudhu etuku bollei hobe: "Ami bhalo nei, ektu amar shathe thako."\n\nKoshto barle shathe shathe 999 number-e call korun. Jokhon iccha hobe, amake bolte paren konta shobcheye bhari lagche.',
    },
  ],
  'care.no': [
    {
      en: 'Thank you for telling me. You can still call 999 now, even if you are alone and do not know what to say. "I need help" is enough. To talk to someone, there is also Kaan Pete Roi: 09612-119911 (daily 3pm–3am, not 24/7; a normal call charge may apply).\n\nUntil someone is with you, move away from anything you could hurt yourself with, and go somewhere with other people if you can. A neighbour or a family member in the next room counts too.',
      bn: 'জানানোর জন্য ধন্যবাদ। একা থাকলেও, কী বলবেন বুঝতে না পারলেও, এখনই 999 নম্বরে কল করতে পারেন। "আমার সাহায্য দরকার" বললেই যথেষ্ট। কথা বলার জন্য কান পেতে রই-ও আছে: 09612-119911 (প্রতিদিন বিকেল ৩টা–রাত ৩টা, ২৪ ঘণ্টা নয়; সাধারণ কল চার্জ লাগতে পারে)।\n\nকেউ কাছে না আসা পর্যন্ত, যা দিয়ে নিজের ক্ষতি হতে পারে তা থেকে দূরে সরে যান। পারলে এমন জায়গায় যান যেখানে মানুষ আছে। প্রতিবেশী বা পাশের ঘরের কেউ হলেও চলবে।',
      rb: 'Jananor jonno dhonnobad. Eka thakleo, ki bolben bujhte na parleo, ekhoni 999 number-e call korte paren. "Amar shahajjo dorkar" bollei jothesto. Kotha bolar jonno Kaan Pete Roi-o ache: 09612-119911 (protidin bikel 3ta–raat 3ta, 24 ghonta noy; shadharon call charge lagte pare).\n\nKeu kache na asha porjonto, ja diye nijer khoti hote pare ta theke dure shore jan. Parle emon jaygay jan jekhane manush ache. Protibeshi ba pasher ghorer keu holeo cholbe.',
    },
  ],

  // ------------------------------------------------ Panic: grounding
  'panic.see': [
    {
      en: 'What you are feeling right now is intense, and it makes sense that your body feels alarmed. This can be very frightening. Panic often eases little by little, though how long it takes is different for everyone.\n\nLet’s do one 30-second reset together:\n1. Drop your shoulders and unclench your jaw.\n2. Breathe in gently for 4 seconds, and let the out-breath fall out for 6 seconds.\n3. Look around slowly.\n\nWhat is one object you can see right now?',
      bn: 'এখন যা হচ্ছে তা খুব তীব্র, শরীর ভয় পেয়ে যাওয়াটা স্বাভাবিক। এমন সময় খুব ভয় লাগতে পারে। প্যানিক অনেক সময় একটু একটু করে কমে, তবে কতক্ষণ লাগবে তা সবার এক রকম নয়।\n\nচলুন একসঙ্গে ৩০ সেকেন্ড একটু থামি:\n১. কাঁধ নামিয়ে দিন, চোয়াল আলগা করুন।\n২. ৪ সেকেন্ড ধরে আস্তে শ্বাস নিন, ৬ সেকেন্ড ধরে ছাড়ুন।\n৩. ধীরে চারপাশে তাকান।\n\nএখন চোখের সামনে কোন একটা জিনিস দেখতে পাচ্ছেন?',
      rb: 'Ekhon ja hocche ta khub tibro, shorir bhoy peye jawata shabhabik. Emon shomoy khub bhoy lagte pare. Panic onek shomoy ektu ektu kore kome, tobe kotokkhon lagbe ta shobar ek rokom noy.\n\nCholun ekshathe 30 second ektu thami:\n1. Kadh namiye din, choyal alga korun.\n2. 4 second dhore aste shash nin, 6 second dhore charun.\n3. Dhire charpashe takan.\n\nEkhon chokher shamne kon ekta jinish dekhte pacchen?',
    },
    {
      en: 'The alarm is loud again. You do not have to handle all of it at once, only this one minute.\n\nThis time, start with your feet. Press them into the floor for 5 seconds, then let go. Do it twice.\n\nNow find something near you with a colour you like. What is it?',
      bn: 'আবারও শরীরে তীব্র অস্থিরতা অনুভব হচ্ছে। সবটা একসঙ্গে সামলাতে হবে না, শুধু এই এক মিনিটে মন দিন।\n\nএবার পা দিয়ে শুরু করি। ৫ সেকেন্ড মেঝেতে পা চেপে ধরুন, তারপর ছেড়ে দিন। দুবার করুন।\n\nএখন কাছাকাছি আপনার পছন্দের রঙের কিছু খুঁজুন। কী পেলেন?',
      rb: 'Abaro shorire tibro osthirota onubhob hocche. Shobta ekshathe shamlate hobe na, shudhu ei ek minute-e mon din.\n\nEbar pa diye shuru kori. 5 second mejhete pa chepe dhorun, tarpor chere din. Dubar korun.\n\nEkhon kachhakachhi apnar pochonder ronger kichu khujun. Ki pelen?',
    },
    {
      en: 'Let’s slow this moment down together. You do not have to fight the feeling, only let it move through.\n\nPut one hand on your belly. Let it rise as you breathe in and sink as you breathe out, three times, with no hurry.\n\nThen look for something that is not moving at all. What did you find?',
      bn: 'চলুন এই মুহূর্তটা একটু ধীর করি। অনুভূতিটার সঙ্গে লড়তে হবে না, শুধু বয়ে যেতে দিন।\n\nএকটা হাত পেটে রাখুন। শ্বাস নিলে হাত উঠবে, ছাড়লে নামবে। তিনবার, কোনো তাড়া নেই।\n\nতারপর এমন কিছু খুঁজুন যা একদম নড়ছে না। কী পেলেন?',
      rb: 'Cholun ei muhurtota ektu dhir kori. Onubhutitar shathe lorte hobe na, shudhu boye jete din.\n\nEkta haat pete rakhun. Shash nile haat uthbe, charle nambe. Tinbar, kono tara nei.\n\nTarpor emon kichu khujun ja ekdom norche na. Ki pelen?',
    },
  ],
  'panic.touch': [
    {
      en: 'Good, stay with that for a moment. It is steady, and it is here with you.\n\nNow touch something close by, like your sleeve, a table or the floor. Is it warm or cool, smooth or rough?',
      bn: 'ভালো। কিছুক্ষণ ওটার দিকেই মন দিন।\n\nএবার কাছের কিছু ছুঁয়ে দেখুন, যেমন জামার হাতা, টেবিল বা মেঝে। গরম না ঠান্ডা? মসৃণ না খসখসে?',
      rb: 'Bhalo. Kichukkhon otar dikei mon din.\n\nEbar kacher kichu chuye dekhun, jemon jamar hata, table ba mejhe. Gorom na thanda? Moshrin na khoshkhoshe?',
    },
    {
      en: 'You found it. Let your eyes rest there while you take one slow breath out.\n\nNow rub your palms together gently, then rest them on your legs. What do you notice in your hands?',
      bn: 'পেয়েছেন। চোখ ওখানেই রেখে একবার ধীরে শ্বাস ছাড়ুন।\n\nএবার দুই হাতের তালু আস্তে ঘষুন, তারপর পায়ের ওপর রাখুন। হাতে কেমন লাগছে?',
      rb: 'Peyechen. Chokh okhanei rekhe ekbar dhire shash charun.\n\nEbar dui hater talu aste ghoshun, tarpor payer opor rakhun. Hate kemon lagche?',
    },
  ],
  'panic.hear': [
    {
      en: 'You are doing this well. Your attention is coming back to the room.\n\nNow listen. A fan, traffic, your own breath, anything counts. What is one sound you can hear?',
      bn: 'আপনি ভালোভাবেই পারছেন। মনটা ধীরে ধীরে ঘরের ভেতর ফিরে আসছে।\n\nএবার কান পেতে শুনুন। ফ্যান, গাড়ি, নিজের শ্বাস, যা-ই হোক। কোন একটা শব্দ শুনতে পাচ্ছেন?',
      rb: 'Apni bhalobhabei parchen. Monta dhire dhire ghorer bhetor fire ashche.\n\nEbar kan pete shunun. Fan, gari, nijer shash, ja-i hok. Kon ekta shobdo shunte pacchen?',
    },
    {
      en: 'That is enough, there is no wrong answer here.\n\nLet your shoulders drop once more. Which sound is the furthest away that you can still hear?',
      bn: 'এটুকুই যথেষ্ট, এখানে ভুল উত্তর বলে কিছু নেই।\n\nকাঁধ আরেকবার নামিয়ে দিন। সবচেয়ে দূরের কোন শব্দটা এখনও শোনা যাচ্ছে?',
      rb: 'Etukui jothesto, ekhane bhul uttor bole kichu nei.\n\nKadh arekbar namiye din. Shobcheye durer kon shobdota ekhono shona jacche?',
    },
  ],
  'panic.rate': [
    {
      en: 'You have used your eyes, your hands and your ears to come back to this moment.\n\nFrom 0 to 10, how strong is the panic now?',
      bn: 'চোখ, হাত আর কান দিয়ে আপনি এই মুহূর্তে ফিরে এসেছেন।\n\n০ থেকে ১০-এর মধ্যে, প্যানিক এখন কতটা?',
      rb: 'Chokh, haat ar kan diye apni ei muhurte fire eshechen.\n\n0 theke 10-er moddhe, panic ekhon kotota?',
    },
    {
      en: 'Good. One more slow breath out, longer than the breath in.\n\nIf 0 is calm and 10 is the worst it can get, what number is the panic at?',
      bn: 'ভালো। আরেকবার ধীরে শ্বাস ছাড়ুন, নেওয়ার চেয়ে একটু বেশি সময় ধরে।\n\n০ মানে শান্ত আর ১০ মানে সবচেয়ে বেশি হলে, প্যানিক এখন কত?',
      rb: 'Bhalo. Arekbar dhire shash charun, neyar cheye ektu beshi shomoy dhore.\n\n0 mane shanto ar 10 mane shobcheye beshi hole, panic ekhon koto?',
    },
  ],
  'panic.still': [
    {
      en: 'It is still strong, and you are still getting through it. It is not your fault, and panic can take a few minutes to ease.\n\nIf you have chest pain or trouble breathing that is new for you or does not ease, please get medical help: call 999 or go to the nearest hospital.\n\nBreathe in for 4 and out for 6, five times. You can also open "Calm space" above to follow along.\n\nAfter the five breaths, what number is it, from 0 to 10?',
      bn: 'এখনও বেশ তীব্র, তবু আপনি সামলে চলেছেন। এতে আপনার কোনো দোষ নেই, প্যানিক কমতে কয়েক মিনিট লাগতে পারে।\n\nবুকে ব্যথা বা শ্বাসকষ্ট যদি আপনার জন্য নতুন হয় বা না কমে, চিকিৎসা সহায়তা নিন: 999 নম্বরে কল করুন বা কাছের হাসপাতালে যান।\n\n৪ গুনে শ্বাস নিন, ৬ গুনে ছাড়ুন, পাঁচবার। চাইলে ওপরে "শান্ত জায়গা" খুলে তার সঙ্গে মিলিয়ে করতে পারেন।\n\nপাঁচবার শ্বাস নেওয়ার পর, ০ থেকে ১০-এর মধ্যে এখন কত?',
      rb: 'Ekhono besh tibro, tobu apni shamle cholechen. Ete apnar kono dosh nei, panic komte koyek minute lagte pare.\n\nBuke betha ba shashkoshto jodi apnar jonno notun hoy ba na kome, chikitshar shahajjo nin: 999 number-e call korun ba kacher hospital-e jan.\n\n4 gune shash nin, 6 gune charun, pachbar. Chaile opore "Calm space" khule tar shathe miliye korte paren.\n\nPachbar shash neyar por, 0 theke 10-er moddhe ekhon koto?',
    },
    {
      en: 'Okay, it needs a little more time. You do not have to do that alone.\n\nIf your body feels different from your usual panic, or it is not easing, please call 999 or go to the nearest hospital.\n\nIf someone is nearby, ask them to sit with you, or use "Reach someone" above. Hold something cool, or splash cool water on your face, and keep the out-breath long.\n\nWhen you are ready, give me the number again, from 0 to 10.',
      bn: 'ঠিক আছে, আরেকটু সময় লাগবে। সেটা একা করতে হবে না।\n\nশরীর যদি আপনার অন্য সময়ের প্যানিকের চেয়ে আলাদা লাগে, বা না কমে, 999 নম্বরে কল করুন বা কাছের হাসপাতালে যান।\n\nকাছে কেউ থাকলে পাশে বসতে বলুন, বা ওপরের "কারো কাছে পৌঁছান" বোতামটি ব্যবহার করুন। ঠান্ডা কিছু হাতে ধরুন, বা মুখে ঠান্ডা পানি দিন, আর শ্বাস ছাড়ুন লম্বা করে।\n\nপ্রস্তুত হলে ০ থেকে ১০-এর মধ্যে সংখ্যাটা আবার বলুন।',
      rb: 'Thik ache, arektu shomoy lagbe. Sheta eka korte hobe na.\n\nShorir jodi apnar onno shomoyer panic-er cheye alada lage, ba na kome, 999 number-e call korun ba kacher hospital-e jan.\n\nKache keu thakle pashe boshte bolun, ba oporer "Reach someone" button-ti bebohar korun. Thanda kichu hate dhorun, ba mukhe thanda pani din, ar shash charun lomba kore.\n\nProstut hole 0 theke 10-er moddhe shonkhata abar bolun.',
    },
  ],
  'panic.end': [
    {
      en: 'It is easing, and you got yourself here one step at a time.\n\nGo gently for the next few minutes: some water, a slow walk around the room, nothing big. If panic keeps coming back, a doctor or counsellor can help you with it.\n\nIf you want, tell me what was happening just before it started.',
      bn: 'এটা কমছে, আর ধাপে ধাপে আপনি নিজেই এটা সামলেছেন।\n\nপরের কয়েক মিনিট একটু ধীরে থাকুন: একটু পানি, ঘরে একটু হাঁটা, বড় কিছু নয়। প্যানিক বারবার ফিরে এলে একজন ডাক্তার বা কাউন্সেলর সাহায্য করতে পারেন।\n\nচাইলে বলতে পারেন, শুরু হওয়ার ঠিক আগে কী হচ্ছিল।',
      rb: 'Eta komche, ar dhape dhape apni nijei eta shamlechen.\n\nPorer koyek minute ektu dhire thakun: ektu pani, ghore ektu hata, boro kichu noy. Panic barbar fire ele ekjon doctor ba counsellor shahajjo korte paren.\n\nChaile bolte paren, shuru howar thik age ki hocchilo.',
    },
    {
      en: 'The wave is going down again. You have now come through it more than once.\n\nYou could write one line in Notes about what helped, so it is easy to find next time. Rest a little before you go back to your day.',
      bn: 'প্যানিক আবার কমছে। আপনি আগেও এটা সামলেছেন, এবারও পেরেছেন।\n\nকী কাজে লাগল, নোটে এক লাইন লিখে রাখতে পারেন, পরেরবার সহজে খুঁজে পাবেন। দিনের কাজে ফেরার আগে একটু বিশ্রাম নিন।',
      rb: 'Panic abar komche. Apni ageo eta shamlechen, ebaro perechen.\n\nKi kaje laglo, Notes-e ek line likhe rakhte paren, porerbar shohoje khuje paben. Diner kaje ferar age ektu bishram nin.',
    },
  ],

  // -------------------------------------- Low energy: one tiny step
  'low.heavy': [
    {
      en: 'Depression and exhaustion make even tiny tasks feel like climbing a mountain. You do not have to fix everything today or force yourself to feel cheerful.\n\nIf typing is tiring, Notes → Quick Check-in only needs a few taps.\n\nOn a scale of 1 to 10, how heavy does today feel?',
      bn: 'মন ভারী আর শরীর ক্লান্ত থাকলে ছোট কাজও পাহাড়ের মতো লাগে। আজই সব ঠিক করতে হবে না, জোর করে হাসিখুশি থাকারও দরকার নেই।\n\nলিখতে ক্লান্ত লাগলে নোটের Quick Check-in-এ শুধু কয়েকটা ট্যাপ করলেই হয়।\n\n১ থেকে ১০-এর মধ্যে, আজকের দিনটা কতটা ভারী লাগছে?',
      rb: 'Mon bhari ar shorir klanto thakle choto kajo paharer moto lage. Aji shob thik korte hobe na, jor kore hashikhushi thakaro dorkar nei.\n\nLikhte klanto lagle Notes-er Quick Check-in-e shudhu koyekta tap korlei hoy.\n\n1 theke 10-er moddhe, ajker dinta kotota bhari lagche?',
    },
    {
      en: 'The heaviness is back, and it is okay to say so again. It does not undo anything you did before.\n\nLet’s look at this moment only, not the whole day. From 1 to 10, how heavy is it right now?',
      bn: 'ভারী ভাবটা আবার এসেছে, আবার বললেও কোনো সমস্যা নেই। আগে যা করেছেন তা এতে মুছে যায় না।\n\nপুরো দিন নয়, শুধু এই মুহূর্তটা দেখি। ১ থেকে ১০-এর মধ্যে, এখন কতটা ভারী?',
      rb: 'Bhari bhabta abar esheche, abar bolleo kono shomossha nei. Age ja korechen ta ete muche jay na.\n\nPuro din noy, shudhu ei muhurtota dekhi. 1 theke 10-er moddhe, ekhon kotota bhari?',
    },
    {
      en: 'Some days take more out of you than others. Being slow today is allowed.\n\nBefore we choose anything to do, let’s check in. If 1 is light and 10 is as heavy as it gets, where are you now?',
      bn: 'কোনো কোনো দিন অন্য দিনের চেয়ে বেশি ক্লান্ত লাগে। আজ ধীরে চললেও চলবে।\n\nকিছু করার আগে একটু দেখে নিই। ১ মানে হালকা আর ১০ মানে সবচেয়ে ভারী হলে, এখন আপনি কোথায়?',
      rb: 'Kono kono din onno diner cheye beshi klanto lage. Aj dhire cholleo cholbe.\n\nKichu korar age ektu dekhe nii. 1 mane halka ar 10 mane shobcheye bhari hole, ekhon apni kothay?',
    },
  ],
  'low.step': [
    {
      en: 'When energy is this low, the goal has to be very small. For example:\n• a few sips of water\n• opening a curtain or a window\n• one short message to someone you trust\n\nWhich one feels doable in the next 5 minutes? It can be something else too.',
      bn: 'শক্তি এত কম থাকলে লক্ষ্যটাও খুব ছোট হওয়া দরকার। যেমন:\n• কয়েক চুমুক পানি\n• পর্দা বা জানালা খোলা\n• বিশ্বাস করেন এমন কাউকে ছোট একটা মেসেজ\n\nআগামী ৫ মিনিটে কোনটা পারবেন বলে মনে হয়? অন্য কিছুও হতে পারে।',
      rb: 'Shokti eto kom thakle lokkhotao khub choto howa dorkar. Jemon:\n• koyek chumuk pani\n• porda ba janala khola\n• bishwash koren emon kauke choto ekta message\n\nAgami 5 minute-e konta parben bole mone hoy? Onno kichuo hote pare.',
    },
    {
      en: 'Let’s pick something so small that it almost feels silly:\n• sitting up, or changing position\n• washing your face\n• standing near some daylight for one minute\n\nWhat would you like to try?',
      bn: 'একদম ছোট কিছু বেছে নিই, যেটা করতে প্রায় কোনো কষ্টই হবে না:\n• উঠে বসা, বা একটু নড়েচড়ে বসা\n• মুখ ধোয়া\n• এক মিনিট দিনের আলোর কাছে দাঁড়ানো\n\nকোনটা চেষ্টা করতে চান?',
      rb: 'Ekdom choto kichu beche nii, jeta korte pray kono koshtoi hobe na:\n• uthe bosha, ba ektu norechore bosha\n• mukh dhowa\n• ek minute diner alor kache darano\n\nKonta cheshta korte chan?',
    },
  ],
  'low.did': [
    {
      en: 'That is a good size for today. You only have to begin it, finishing is optional.\n\nGo and do the first bit now. This chat will still be here. When you are back, how did it go?',
      bn: 'আজকের জন্য এটুকুই যথেষ্ট। শুধু শুরু করলেই হবে, শেষ করাটা বাধ্যতামূলক নয়।\n\nএখনই প্রথম অংশটুকু করে আসুন। এই চ্যাট এখানেই থাকবে। ফিরে এসে বলুন, কেমন হলো?',
      rb: 'Ajker jonno etukui jothesto. Shudhu shuru korlei hobe, shesh korata baddhotamulok noy.\n\nEkhoni prothom ongshotuku kore ashun. Ei chat ekhanei thakbe. Fire eshe bolun, kemon holo?',
    },
    {
      en: 'Good choice. You can do it slowly, or do only half of it.\n\nTake your time, there is no timer. Were you able to try it?',
      bn: 'ভালো বেছেছেন। ধীরে করতে পারেন, অর্ধেক করলেও চলবে।\n\nসময় নিন, কোনো তাড়া নেই। চেষ্টা করতে পারলেন?',
      rb: 'Bhalo bechechen. Dhire korte paren, ordhek korleo cholbe.\n\nShomoy nin, kono tara nei. Cheshta korte parlen?',
    },
  ],
  'low.again': [
    {
      en: 'Let’s check the weight once more. It may have moved, or it may not have, and both are fine.\n\nFrom 1 to 10, how heavy is it now?',
      bn: 'কতটা ভারী লাগছে, আরেকবার দেখে নিই। একটু বদলাতে পারে, না-ও বদলাতে পারে, দুটোই ঠিক আছে।\n\n১ থেকে ১০-এর মধ্যে, এখন কতটা ভারী?',
      rb: 'Kotota bhari lagche, arekbar dekhe nii. Ektu bodlate pare, na-o bodlate pare, dutoi thik ache.\n\n1 theke 10-er moddhe, ekhon kotota bhari?',
    },
    {
      en: 'Pause here for a breath.\n\nIf you had to give the heaviness a number again, from 1 to 10, what would it be?',
      bn: 'এখানে একটু থেমে একটা শ্বাস নিন।\n\nভারী ভাবটাকে আবার ১ থেকে ১০-এর মধ্যে একটা সংখ্যা দিলে, কত হবে?',
      rb: 'Ekhane ektu theme ekta shash nin.\n\nBhari bhabtake abar 1 theke 10-er moddhe ekta shonkha dile, koto hobe?',
    },
  ],
  'low.end': [
    {
      en: 'Whatever the number is, you showed up for yourself today. Low energy is not laziness, and small steps count.\n\nIf most days have felt like this for a couple of weeks, talking to a doctor or counsellor is worth it. You deserve that support.\n\nWould you like to rest now, or tell me what has been taking the most out of you?',
      bn: 'ফলাফল যা-ই হোক, আজ আপনি নিজের যত্নে একটা পদক্ষেপ নিয়েছেন। শক্তি কম থাকা মানে অলসতা নয়, ছোট ছোট পদক্ষেপেরও মূল্য আছে।\n\nকয়েক সপ্তাহ ধরে বেশিরভাগ দিন এমন লাগলে, একজন ডাক্তার বা কাউন্সেলরের সঙ্গে কথা বলা ভালো। এই সাহায্য আপনার প্রাপ্য।\n\nএখন একটু বিশ্রাম নেবেন, নাকি বলবেন কোন জিনিসটা সবচেয়ে বেশি ক্লান্ত করছে?',
      rb: 'Folafol ja-i hok, aj apni nijer jotne ekta podokkhep niyechen. Shokti kom thaka mane oloshota noy, choto choto podokkheper-o mullo ache.\n\nKoyek shoptaho dhore beshirbhag din emon lagle, ekjon doctor ba counsellor-er shathe kotha bola bhalo. Ei shahajjo apnar prappo.\n\nEkhon ektu bishram neben, naki bolben kon jinishta shobcheye beshi klanto korche?',
    },
    {
      en: 'That is enough for now. You do not need to earn rest.\n\nLater today, one more small thing is plenty. If you can, let one person know it has been a heavy day.',
      bn: 'এখনকার জন্য এটুকুই যথেষ্ট। বিশ্রাম নিতে হলে আগে কিছু করে দেখাতে হয় না।\n\nআজ পরে আর একটা ছোট কাজই অনেক। পারলে একজনকে জানান যে দিনটা ভারী যাচ্ছে।',
      rb: 'Ekhonkar jonno etukui jothesto. Bishram nite hole age kichu kore dekhate hoy na.\n\nAj pore ar ekta choto kaji onek. Parle ekjonke janan je dinta bhari jacche.',
    },
  ],

  // --------------------------------------- Worry: testing the thought
  'worry.predict': [
    {
      en: 'Anxious thoughts often sound like urgent predictions ("what if something terrible happens?"), even when they are just possibilities.\n\nLet’s gently test that thought, one question at a time.\n\nWhat exactly is your mind predicting will happen?',
      bn: 'দুশ্চিন্তা অনেক সময় ভবিষ্যদ্বাণীর মতো শোনায় ("যদি খারাপ কিছু হয়?"), অথচ সেটা শুধু একটা সম্ভাবনা।\n\nচলুন আস্তে আস্তে, একটা একটা প্রশ্ন করে ভাবনাটা যাচাই করি।\n\nকী ঘটতে পারে বলে আপনার মনে হচ্ছে, যেটা নিয়ে আপনি ভয় পাচ্ছেন?',
      rb: 'Dushchinta onek shomoy bhobisshotbanir moto shonay ("jodi kharap kichu hoy?"), othocho sheta shudhu ekta shombhabona.\n\nCholun aste aste, ekta ekta proshno kore bhabnata jachai kori.\n\nKi ghotte pare bole apnar mone hocche, jeta niye apni bhoy pacchen?',
    },
    {
      en: 'Worry has a way of coming round again. That does not make it more true.\n\nLet’s put it into one plain sentence, starting with "I am afraid that…". How would you finish it?',
      bn: 'দুশ্চিন্তা ঘুরে ঘুরে আসে। তাতে সেটা বেশি সত্যি হয়ে যায় না।\n\nচলুন এক বাক্যে সহজ করে লিখি, "আমার ভয় হচ্ছে যে…" দিয়ে শুরু করে। বাকিটা কীভাবে লিখবেন?',
      rb: 'Dushchinta ghure ghure ashe. Tate sheta beshi shotti hoye jay na.\n\nCholun ek bakke shohoj kore likhi, "Amar bhoy hocche je…" diye shuru kore. Bakita kibhabe likhben?',
    },
    {
      en: 'It sounds like your mind is working hard to keep you ready for something.\n\nLet’s see what it is getting you ready for. If the worry came true, what is the first thing that would happen?',
      bn: 'মনে হচ্ছে কোনো একটা বিষয় নিয়ে মন বারবার সতর্ক হয়ে উঠছে।\n\nদেখি সেটা কী। দুশ্চিন্তাটা সত্যি হলে সবার আগে কী ঘটবে?',
      rb: 'Mone hocche kono ekta bishoy niye mon barbar shotorko hoye uthche.\n\nDekhi sheta ki. Dushchinta shotti hole shobar age ki ghotbe?',
    },
  ],
  'worry.evidence': [
    {
      en: 'A worry is easier to look at slowly, one piece at a time.\n\nThink like a fair judge now: what facts tell you this will happen? A feeling is real, but it is not a fact yet.',
      bn: 'ধীরে, একটু একটু করে দেখলে দুশ্চিন্তাকে বোঝা সহজ হয়।\n\nএবার একটু নিরপেক্ষভাবে ভাবুন: এটা যে ঘটবেই, তার কী প্রমাণ আছে? ভয়টা সত্যি, কিন্তু ভয় পাওয়া আর সেটা ঘটা এক কথা নয়।',
      rb: 'Dhire, ektu ektu kore dekhle dushchintake bojha shohoj hoy.\n\nEbar ektu niropekkhobhabe bhabun: eta je ghotbei, tar ki proman ache? Bhoyta shotti, kintu bhoy pawa ar sheta ghota ek kotha noy.',
    },
    {
      en: 'That does sound frightening to carry around.\n\nLet’s check it. What have you actually seen or heard that points to it, and what is your mind filling in?',
      bn: 'এমন চিন্তা নিয়ে থাকা সত্যিই কঠিন।\n\nচলুন একটু যাচাই করি। এর মধ্যে কতটুকু আপনি নিজে দেখেছেন বা শুনেছেন, আর কতটুকু আশঙ্কা থেকে মনে হচ্ছে?',
      rb: 'Emon chinta niye thaka shotti kothin.\n\nCholun ektu jachai kori. Er moddhe kototuku apni nije dekhechen ba shunechen, ar kototuku ashongka theke mone hocche?',
    },
  ],
  'worry.other': [
    {
      en: 'Okay. That is one side of it.\n\nNow the other side: what else could happen instead? If a close friend had this same worry, what would you tell them?',
      bn: 'আচ্ছা। এটা একটা দিক।\n\nএবার অন্য দিকটা: এর বদলে আর কী কী হতে পারে? কাছের কোনো বন্ধুর এই একই দুশ্চিন্তা হলে তাকে কী বলতেন?',
      rb: 'Accha. Eta ekta dik.\n\nEbar onno dikta: er bodole ar ki ki hote pare? Kacher kono bondhur ei eki dushchinta hole take ki bolten?',
    },
    {
      en: 'You are looking at it honestly, and that takes effort.\n\nHas a worry like this turned out differently before? What happened that time?',
      bn: 'আপনি সততার সঙ্গে বিষয়টা দেখছেন, এটা সহজ নয়।\n\nএমন কোনো দুশ্চিন্তা কি আগে অন্যরকম হয়ে শেষ হয়েছে? তখন কী হয়েছিল?',
      rb: 'Apni shototar shathe bishoyta dekhchen, eta shohoj noy.\n\nEmon kono dushchinta ki age onnorokom hoye shesh hoyeche? Tokhon ki hoyechilo?',
    },
  ],
  'worry.rate': [
    {
      en: 'Keep both sides in view, the fear and the other possibility. You do not have to believe one of them completely.\n\nFrom 0 to 10, how strong is the worry now?',
      bn: 'দুটো দিকই সামনে রাখুন, ভয়টা আর অন্য সম্ভাবনাটা। কোনো একটাকে পুরোপুরি বিশ্বাস করতে হবে না।\n\n০ থেকে ১০-এর মধ্যে, দুশ্চিন্তা এখন কতটা?',
      rb: 'Duto dik-i shamne rakhun, bhoyta ar onno shombhabonata. Kono ektake puropuri bishwash korte hobe na.\n\n0 theke 10-er moddhe, dushchinta ekhon kotota?',
    },
    {
      en: 'That is worth remembering the next time this worry shows up.\n\nTake one slow breath. What number would you give the worry now, from 0 to 10?',
      bn: 'এই দুশ্চিন্তা আবার এলে কথাটা মনে রাখার মতো।\n\nএকবার ধীরে শ্বাস নিন। ০ থেকে ১০-এর মধ্যে দুশ্চিন্তাকে এখন কত দেবেন?',
      rb: 'Ei dushchinta abar ele kothata mone rakhar moto.\n\nEkbar dhire shash nin. 0 theke 10-er moddhe dushchintake ekhon koto deben?',
    },
  ],
  'worry.end': [
    {
      en: 'The goal was never to reach zero, only to give the thought a little less space.\n\nIf there is one thing you can do about it today, write it down and do just that. If there is nothing to do yet, it can wait in Notes, or you can take a short break with the calm games.\n\nIf worry fills most of your days, a counsellor or doctor can help you with it.',
      bn: 'দুশ্চিন্তা পুরোপুরি দূর করতেই হবে এমন নয়, চাপটা একটু কমলেও সেটা অনেক।\n\nআজ এ নিয়ে করার মতো একটা কাজ থাকলে সেটা লিখে শুধু সেটুকুই করুন। এখনই কিছু করার না থাকলে নোটে লিখে রেখে দিন, বা চাইলে শান্ত খেলায় একটু বিরতি নিন।\n\nবেশিরভাগ দিন দুশ্চিন্তায় কাটলে একজন কাউন্সেলর বা ডাক্তার সাহায্য করতে পারেন।',
      rb: 'Dushchinta puropuri dur kortei hobe emon noy, chapta ektu komleo sheta onek.\n\nAj e niye korar moto ekta kaj thakle sheta likhe shudhu shetukui korun. Ekhoni kichu korar na thakle Notes-e likhe rekhe din, ba chaile calm games-e ektu biroti nin.\n\nBeshirbhag din dushchintay katle ekjon counsellor ba doctor shahajjo korte paren.',
    },
    {
      en: 'You took the time to look at this thought, and that gets easier with practice.\n\nLet it be for now. If it comes back tonight, you can say to yourself: "I have already thought about this today."',
      bn: 'আপনি সময় নিয়ে ভাবনাটা দেখেছেন। চর্চা করলে এটা আরও সহজ হয়।\n\nএখন ওটা থাকুক। রাতে আবার এলে নিজেকে বলতে পারেন: "আজ এটা নিয়ে আমি ভেবেছি।"',
      rb: 'Apni shomoy niye bhabnata dekhechen. Chorcha korle eta aro shohoj hoy.\n\nEkhon ota thakuk. Raate abar ele nijeke bolte paren: "Aj eta niye ami bhebechi."',
    },
  ],

  // ---------------------------------------------------- Everything else
  open: [
    {
      en: 'I hear you. Thank you for putting what you are carrying into words.\n\nWe can take this slowly, one piece at a time. Does this feel closer to a sudden rush of panic, ongoing anxious worry, or heavy low energy?',
      bn: 'মনের কথা ভাষায় প্রকাশ করার জন্য ধন্যবাদ।\n\nধীরে ধীরে, একটু একটু করে এগোই। এটা কি হঠাৎ প্যানিকের মতো, নাকি চলতে থাকা দুশ্চিন্তা, নাকি ভারী ক্লান্ত ভাব?',
      rb: 'Moner kotha bhashay prokash korar jonno dhonnobad.\n\nDhire dhire, ektu ektu kore egoi. Eta ki hothat panic-er moto, naki cholte thaka dushchinta, naki bhari klanto bhab?',
    },
    {
      en: 'Thank you for telling me. I work from a small set of guided steps on this device, so I may not catch everything you mean.\n\nWhat do you notice most right now: something in your body, a thought that keeps coming back, or having no energy?',
      bn: 'বলার জন্য ধন্যবাদ। আমি এই ডিভাইসে থাকা কয়েকটা নির্দেশিত ধাপ দিয়ে কাজ করি, তাই সব কথা হয়তো ধরতে পারব না।\n\nএখন সবচেয়ে বেশি কী টের পাচ্ছেন: শরীরে কিছু, বারবার ফিরে আসা কোনো ভাবনা, নাকি একদম শক্তি না থাকা?',
      rb: 'Bolar jonno dhonnobad. Ami ei device-e thaka koyekta nirdeshito dhap diye kaj kori, tai shob kotha hoyto dhorte parbo na.\n\nEkhon shobcheye beshi ki ter pacchen: shorire kichu, barbar fire asha kono bhabna, naki ekdom shokti na thaka?',
    },
    {
      en: 'That is okay to share here, in any order and in any words.\n\nIf you would like something to do with me, write "panic", "worry" or "low energy", and we will take it step by step. Calm space and Notes are there too if typing is tiring.',
      bn: 'এখানে যেভাবে খুশি বলতে পারেন। বাংলা, রোমান হরফে বাংলা বা ইংরেজি, তিনটিই চলবে।\n\nএকসঙ্গে কিছু করতে চাইলে লিখুন "প্যানিক", "দুশ্চিন্তা" বা "ক্লান্ত", আমরা ধাপে ধাপে এগোব। লিখতে ক্লান্ত লাগলে শান্ত জায়গা আর নোটও আছে।',
      rb: 'Ekhane jebhabe khushi bolte paren. Bangla, Roman horofe Bangla ba English, tintai cholbe.\n\nEkshathe kichu korte chaile likhun "panic", "dushchinta" ba "klanto", amra dhape dhape egobo. Likhte klanto lagle Calm space ar Notes-o ache.',
    },
  ],
  // Neutral until the user has self-selected a path (#350): never
  // redirect everyone to one tradition's texts. Path-specific
  // wordings live in FAITH_SCRIPTS below.
  faith: [
    {
      en: 'I cannot quote or generate religious texts here, so you never receive a misquoted verse from any tradition. In Faith Corner you can self-select Islam, Hinduism, Christianity, or secular/agnostic reflection — or skip it entirely. Nothing is chosen for you.\n\nWhenever you want to carry on here, just write to me.',
      bn: 'আমি এখানে ধর্মীয় লেখা উদ্ধৃত করি না বা তৈরি করি না, যাতে কোনো ধর্মেরই ভুল উদ্ধৃতি আপনি না পান। "বিশ্বাসের কোণ"-এ আপনি নিজে ইসলাম, হিন্দুধর্ম, খ্রিস্টধর্ম, বা ধর্মনিরপেক্ষ/অজ্ঞেয়বাদী ভাবনা বেছে নিতে পারেন — অথবা পুরোপুরি বাদও দিতে পারেন। আপনার জন্য কিছুই বেছে দেওয়া হয় না।\n\nএখানে আবার শুরু করতে চাইলে শুধু লিখুন।',
      rb: 'Ami ekhane dhormiyo lekha uddhrito kori na ba toiri kori na, jate kono dhormeri bhul uddhriti apni na pan. "Faith Corner"-e apni nije Islam, Hindudhormo, Khristodhormo, ba dhormoniropekkho/oggeyobadi bhabna beche nite paren — othoba puropuri bad-o dite paren. Apnar jonno kichui beche deya hoy na.\n\nEkhane abar shuru korte chaile shudhu likhun.',
    },
    {
      en: 'For that, Faith Corner is the right place. Its content follows the path you choose there yourself, and I would not want to get any tradition’s words wrong.\n\nTake the time you need there. We can continue here afterwards.',
      bn: 'এর জন্য "বিশ্বাসের কোণ"-ই ঠিক জায়গা। সেখানকার বিষয়বস্তু আপনার নিজের বেছে নেওয়া পথ অনুযায়ী হয়, আর আমি কোনো ধর্মের কথাই ভুল বলতে চাই না।\n\nসেখানে যতক্ষণ দরকার সময় নিন। পরে এখানে আবার এগোনো যাবে।',
      rb: 'Er jonno "Faith Corner"-i thik jayga. Shekhankar bishoybostu apnar nijer beche neya poth onujayi hoy, ar ami kono dhormeri kotha bhul bolte chai na.\n\nShekhane jotokkhon dorkar shomoy nin. Pore ekhane abar egono jabe.',
    },
  ],
  thanks: [
    {
      en: 'You are welcome. You did the hard part yourself.\n\nCome back whenever you want to, even if it is about the same thing.',
      bn: 'কোনো ব্যাপার না। কঠিন অংশটা আপনি নিজেই করেছেন।\n\nযখন ইচ্ছা আবার আসবেন, একই কথা নিয়ে হলেও।',
      rb: 'Kono bepar na. Kothin ongshota apni nijei korechen.\n\nJokhon iccha abar ashben, eki kotha niye holeo.',
    },
    {
      en: 'Anytime. Go gently with yourself for the rest of today.',
      bn: 'যেকোনো সময়। আজকের বাকি দিনটা নিজের একটু যত্ন নিন।',
      rb: 'Jekono shomoy. Ajker baki dinta nijer ektu jotno nin.',
    },
  ],
  better: [
    {
      en: 'It is good that it feels a little lighter. Let that be enough for now.\n\nIf you like, note one thing that helped, so you can find it again on a harder day.',
      bn: 'একটু হালকা লাগছে, এটা ভালো খবর। এখনকার জন্য এটুকুই যথেষ্ট।\n\nচাইলে কী কাজে লাগল তা লিখে রাখুন, কঠিন দিনে আবার খুঁজে পাবেন।',
      rb: 'Ektu halka lagche, eta bhalo khobor. Ekhonkar jonno etukui jothesto.\n\nChaile ki kaje laglo ta likhe rakhun, kothin dine abar khuje paben.',
    },
    {
      en: 'That is good to hear. You can stop here, there is nothing more you need to do.\n\nIf it gets heavy again, just write.',
      bn: 'এটা ভালো খবর। এখানেই থামতে পারেন, আর কিছু করার দরকার নেই।\n\nআবার ভারী লাগলে শুধু লিখুন।',
      rb: 'Eta bhalo khobor. Ekhanei thamte paren, ar kichu korar dorkar nei.\n\nAbar bhari lagle shudhu likhun.',
    },
  ],
  stop: [
    {
      en: 'Of course, we can stop here. You do not have to finish anything.\n\nCalm space is there if you want something quiet, and you can write to me whenever you like.',
      bn: 'অবশ্যই, এখানেই থামি। কিছুই শেষ করতে হবে না।\n\nচুপচাপ কিছু চাইলে শান্ত জায়গা আছে, আর যখন ইচ্ছা আমাকে লিখতে পারেন।',
      rb: 'Oboshshoi, ekhanei thami. Kichui shesh korte hobe na.\n\nChupchap kichu chaile Calm space ache, ar jokhon iccha amake likhte paren.',
    },
    {
      en: 'Okay, let’s leave it there. Resting is a fine choice.',
      bn: 'ঠিক আছে, এখানেই থাক। বিশ্রাম নেওয়াও ভালো সিদ্ধান্ত।',
      rb: 'Thik ache, ekhanei thak. Bishram neyao bhalo siddhanto.',
    },
  ],
} satisfies Record<string, Copy[]>;

export type ScriptId = keyof typeof SCRIPTS;
export type Theme = 'panic' | 'low' | 'worry';

/**
 * Faith replies for a user who has self-selected a path (#350).
 * Each wording points only to that path's curated Faith Corner
 * content; the guide itself never quotes religious text.
 */
export const FAITH_SCRIPTS: Record<
  'islam' | 'hinduism' | 'christianity' | 'secular',
  Copy[]
> = {
  islam: [
    {
      en: 'I cannot quote or generate religious texts here, so you never receive misquoted verses or hadith. Since you chose the Islam path, you can open Faith Corner anytime for verified Qur’an passages, recitations, and authentic duas.\n\nWhenever you want to carry on here, just write to me.',
      bn: 'আমি এখানে ধর্মীয় লেখা উদ্ধৃত করি না বা তৈরি করি না, যাতে আপনি কখনও ভুল উদ্ধৃতি না পান। আপনি ইসলামের পথ বেছে নিয়েছেন বলে, যাচাই করা আয়াত, তিলাওয়াত ও দোয়ার জন্য যেকোনো সময় "বিশ্বাসের কোণ" খুলতে পারেন।\n\nএখানে আবার শুরু করতে চাইলে শুধু লিখুন।',
      rb: 'Ami ekhane dhormiyo lekha uddhrito kori na ba toiri kori na, jate apni kokhono bhul uddhriti na pan. Apni Islam-er poth beche niyechen bole, jachai kora ayat, tilawat o doar jonno jekono shomoy "Faith Corner" khulte paren.\n\nEkhane abar shuru korte chaile shudhu likhun.',
    },
  ],
  hinduism: [
    {
      en: 'I cannot quote or generate religious texts here, so you never receive a misquoted verse. Since you chose the Hindu path, Faith Corner has gentle Hindu reflection cards — quiet sitting, a familiar name or prayer of your own, gratitude, and seva.\n\nWhenever you want to carry on here, just write to me.',
      bn: 'আমি এখানে ধর্মীয় লেখা উদ্ধৃত করি না বা তৈরি করি না, যাতে আপনি কখনও ভুল উদ্ধৃতি না পান। আপনি হিন্দুধর্মের পথ বেছে নিয়েছেন বলে, "বিশ্বাসের কোণ"-এ হিন্দু ভাবনার সহজ কার্ড আছে — চুপচাপ বসা, আপনার নিজের পরিচিত নাম বা প্রার্থনা, কৃতজ্ঞতা ও সেবা।\n\nএখানে আবার শুরু করতে চাইলে শুধু লিখুন।',
      rb: 'Ami ekhane dhormiyo lekha uddhrito kori na ba toiri kori na, jate apni kokhono bhul uddhriti na pan. Apni Hindudhormer poth beche niyechen bole, "Faith Corner"-e Hindu bhabnar shohoj card ache — chupchap bosha, apnar nijer porichito naam ba prarthona, kritoggota o seba.\n\nEkhane abar shuru korte chaile shudhu likhun.',
    },
  ],
  christianity: [
    {
      en: 'I cannot quote or generate religious texts here, so you never receive a misquoted verse. Since you chose the Christian path, Faith Corner has gentle Christian reflection cards — prayer in your own words, reading a psalm from your own Bible, hymns, and community.\n\nWhenever you want to carry on here, just write to me.',
      bn: 'আমি এখানে ধর্মীয় লেখা উদ্ধৃত করি না বা তৈরি করি না, যাতে আপনি কখনও ভুল উদ্ধৃতি না পান। আপনি খ্রিস্টধর্মের পথ বেছে নিয়েছেন বলে, "বিশ্বাসের কোণ"-এ খ্রিস্টীয় ভাবনার সহজ কার্ড আছে — নিজের ভাষায় প্রার্থনা, নিজের বাইবেল থেকে গীত পড়া, স্তোত্র ও সম্প্রদায়।\n\nএখানে আবার শুরু করতে চাইলে শুধু লিখুন।',
      rb: 'Ami ekhane dhormiyo lekha uddhrito kori na ba toiri kori na, jate apni kokhono bhul uddhriti na pan. Apni Khristodhormer poth beche niyechen bole, "Faith Corner"-e Khristiyo bhabnar shohoj card ache — nijer bhashay prarthona, nijer Bible theke geet pora, stotra o shomproday.\n\nEkhane abar shuru korte chaile shudhu likhun.',
    },
  ],
  secular: [
    {
      en: 'You chose secular/agnostic reflection, so I will not redirect you to religious texts. Faith Corner has secular reflection cards — noticing nature, a breathing pause, writing honestly, and one small action that fits your values.\n\nWhenever you want to carry on here, just write to me.',
      bn: 'আপনি ধর্মনিরপেক্ষ/অজ্ঞেয়বাদী ভাবনা বেছে নিয়েছেন, তাই আমি আপনাকে ধর্মীয় লেখার দিকে পাঠাব না। "বিশ্বাসের কোণ"-এ ধর্মনিরপেক্ষ ভাবনার কার্ড আছে — প্রকৃতি লক্ষ্য করা, শ্বাসের বিরতি, সত্যি করে লেখা, আর আপনার মূল্যবোধের সঙ্গে মেলা একটি ছোট কাজ।\n\nএখানে আবার শুরু করতে চাইলে শুধু লিখুন।',
      rb: 'Apni dhormoniropekkho/oggeyobadi bhabna beche niyechen, tai ami apnake dhormiyo lekhar dike pathabo na. "Faith Corner"-e dhormoniropekkho bhabnar card ache — prokriti lokkho kora, shasher biroti, shotti kore lekha, ar apnar mullobodher shathe mela ekti choto kaj.\n\nEkhane abar shuru korte chaile shudhu likhun.',
    },
  ],
};

/**
 * Pre-#350 faith wordings, kept only so the guide still recognises
 * its own replies in an older chat history. Never sent any more:
 * they redirected every user to Qur’an/dua content.
 */
export const LEGACY_FAITH_WORDINGS: string[] = [
  'I cannot quote or generate religious texts here, so you never receive misquoted verses or hadith. You can open Faith Corner anytime for verified Qur’an passages, recitations, and authentic duas.\n\nWhenever you want to carry on here, just write to me.',
  'আমি এখানে ধর্মীয় লেখা উদ্ধৃত করি না বা তৈরি করি না, যাতে আপনি কখনও ভুল উদ্ধৃতি না পান। যাচাই করা আয়াত, তিলাওয়াত ও দোয়ার জন্য যেকোনো সময় "বিশ্বাসের কোণ" খুলতে পারেন।\n\nএখানে আবার শুরু করতে চাইলে শুধু লিখুন।',
  'Ami ekhane dhormiyo lekha uddhrito kori na ba toiri kori na, jate apni kokhono bhul uddhriti na pan. Jachai kora ayat, tilawat o doar jonno jekono shomoy "Faith Corner" khulte paren.\n\nEkhane abar shuru korte chaile shudhu likhun.',
  'For that, Faith Corner is the right place. Its passages and duas are checked, and I would not want to get the words wrong.\n\nTake the time you need there. We can continue here afterwards.',
  'এর জন্য "বিশ্বাসের কোণ"-ই ঠিক জায়গা। সেখানকার আয়াত ও দোয়া যাচাই করা, আর আমি কথাগুলো ভুল বলতে চাই না।\n\nসেখানে যতক্ষণ দরকার সময় নিন। পরে এখানে আবার এগোনো যাবে।',
  'Er jonno "Faith Corner"-i thik jayga. Shekhankar ayat o doa jachai kora, ar ami kothagulo bhul bolte chai na.\n\nShekhane jotokkhon dorkar shomoy nin. Pore ekhane abar egono jabe.',
];

/** One short line before a script, to pick up what the person said. */
export const ACKS = {
  unsure: () => ({
    en: 'That is okay. You do not need to have an answer.',
    bn: 'কোনো সমস্যা নেই। উত্তর জানা থাকতেই হবে এমন নয়।',
    rb: 'Kono shomossha nei. Uttor jana thaktei hobe emon noy.',
  }),
  pickForYou: () => ({
    en: 'That is okay, choosing takes energy too. Let’s make it a few sips of water.',
    bn: 'কোনো সমস্যা নেই, বেছে নিতেও শক্তি লাগে। তাহলে কয়েক চুমুক পানিই হোক।',
    rb: 'Kono shomossha nei, beche niteo shokti lage. Tahole koyek chumuk pani-i hok.',
  }),
  did: () => ({
    en: 'You did it, on a day when that is not easy.',
    bn: 'আপনি পেরেছেন, এমন দিনে যখন এটা সহজ নয়।',
    rb: 'Apni perechen, emon dine jokhon eta shohoj noy.',
  }),
  didNot: () => ({
    en: 'That is alright. Some days even the small thing is too much, and it can wait.',
    bn: 'ঠিক আছে। কোনো কোনো দিন ছোট কাজটাও বেশি হয়ে যায়, ওটা পরে হলেও চলবে।',
    rb: 'Thik ache. Kono kono din choto kajtao beshi hoye jay, ota pore holeo cholbe.',
  }),
  heavy: (n: number) => ({
    en: `Thank you, ${n} out of 10.`,
    bn: `ধন্যবাদ, ১০-এর মধ্যে ${bnDigits(n)}।`,
    rb: `Dhonnobad, 10-er moddhe ${n}.`,
  }),
  veryHeavy: (n: number) => ({
    en: `${n} out of 10 is a lot to carry. You do not have to carry it alone: someone you trust, a doctor or a counsellor can help.`,
    bn: `১০-এর মধ্যে ${bnDigits(n)} মানে সত্যিই অনেক কষ্ট হচ্ছে। একা সামলাতে হবে না: বিশ্বাস করেন এমন কেউ, একজন ডাক্তার বা কাউন্সেলর সাহায্য করতে পারেন।`,
    rb: `10-er moddhe ${n} mane shotti onek koshto hocche. Eka shamlate hobe na: bishwash koren emon keu, ekjon doctor ba counsellor shahajjo korte paren.`,
  }),
  lower: (from: number, to: number) => ({
    en: `You said ${from} earlier, and now it is ${to}. That is a real change.`,
    bn: `আগে বলেছিলেন ${bnDigits(from)}, এখন ${bnDigits(to)}। এটা সত্যিই একটা পরিবর্তন।`,
    rb: `Age bolechilen ${from}, ekhon ${to}. Eta shotti ekta poriborton.`,
  }),
  notLower: (from: number, to: number) => ({
    en: `You said ${from} earlier, and now it is ${to}. That does not mean you did anything wrong. Someone you trust can sit with you in this.`,
    bn: `আগে বলেছিলেন ${bnDigits(from)}, এখন ${bnDigits(to)}। এর মানে এই নয় যে আপনি কিছু ভুল করেছেন। বিশ্বাস করেন এমন কেউ এই সময়টা আপনার পাশে থাকতে পারেন।`,
    rb: `Age bolechilen ${from}, ekhon ${to}. Er mane ei noy je apni kichu bhul korechen. Bishwash koren emon keu ei shomoyta apnar pashe thakte paren.`,
  }),
  recall: (theme: Theme, n: number) =>
    ({
      panic: {
        en: `Earlier in this chat you put the panic at ${n} out of 10.`,
        bn: `এই চ্যাটে আগে প্যানিক ১০-এর মধ্যে ${bnDigits(n)} বলেছিলেন।`,
        rb: `Ei chat-e age panic 10-er moddhe ${n} bolechilen.`,
      },
      low: {
        en: `Earlier in this chat you said the heaviness was ${n} out of 10.`,
        bn: `এই চ্যাটে আগে ভারী ভাবটা ১০-এর মধ্যে ${bnDigits(n)} বলেছিলেন।`,
        rb: `Ei chat-e age bhari bhabta 10-er moddhe ${n} bolechilen.`,
      },
      worry: {
        en: `Earlier in this chat you put the worry at ${n} out of 10.`,
        bn: `এই চ্যাটে আগে দুশ্চিন্তা ১০-এর মধ্যে ${bnDigits(n)} বলেছিলেন।`,
        rb: `Ei chat-e age dushchinta 10-er moddhe ${n} bolechilen.`,
      },
    })[theme],
  thought: (words: string) => ({
    en: `You started with this thought: “${words}”`,
    bn: `আপনি এই ভাবনাটা দিয়ে শুরু করেছিলেন: “${words}”`,
    rb: `Apni ei bhabnata diye shuru korechilen: “${words}”`,
  }),
} satisfies Record<string, (...args: never[]) => Copy>;

function bnDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => String.fromCharCode(0x09e6 + +d));
}
