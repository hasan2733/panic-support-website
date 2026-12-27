# Data Dictionary

Private tree `users/{uid}/{collection}/{doc}`, owner+verified only, whitelist: thoughtRecords, episodes, reflections, practiceSessions, favorites, faithNotes, chatMessages, plans (fixed safety-plan), copingCards (fixed default), moodLogs, sleepLogs, settings (incl. trustedContacts <=50, openrouter key/model), exposureSteps, dailyCheckins, routineItems (name<=80, <=6 times, food enum), routineLog (taken/skipped).
Shared: adminUsers/{uid} directory summary (owner writes; admin/moderator read; no private content), siteContent (verified read; admin/moderator write), moderators/{email} (admin writes; own-doc read).
On-device: guest data, theme/language, PIN hash, provider choice; export/delete via dataStores registry. Retention: until user deletes/export-wipes; no server retention jobs.
