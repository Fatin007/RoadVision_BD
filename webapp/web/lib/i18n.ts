"use client";

// English / Bangla for the website. The choice is kept on the device (localStorage);
// the first visit follows the phone's language. No URL prefixes or cookies, so every
// page can still be prerendered.
//
// t("key", { n: 3 }) fills {n}; numbers are written in Bangla digits in Bangla.
// An English entry can be [one, other] for words that change with a count.

import { useMemo, useSyncExternalStore } from "react";

export type Lang = "en" | "bn";
type Entry = string | readonly [string, string];

const en = {
  // Site
  "site.tagline": "pothole reports",
  "nav.myReports": "My reports",
  "nav.signIn": "Sign in",
  "nav.signOut": "Sign out",
  "nav.report": "Report",
  "nav.privacy": "Privacy",
  "nav.feedback": "Feedback",
  "lang.switch": "বাংলা",
  "lang.switchLabel": "বাংলায় দেখুন",
  "common.loading": "Loading…",
  "common.backToMap": "← Back to the map",
  "common.map": "← Map",
  "common.tryAgain": "Try again",
  "common.cancel": "Cancel",
  "common.reportPothole": "Report a pothole",
  "common.openMap": "Open the map",
  "common.share": "Share",
  "common.linkCopied": "Link copied",
  "common.potholeN": "Pothole #{id}",
  "common.reports": ["{n} report", "{n} reports"],
  "common.potholes": ["{n} pothole", "{n} potholes"],
  "common.responsibleAuthority": "Responsible authority",
  "common.noImage": "No image",
  "common.sessionEnded": "Your session ended. Sign in again.",

  // Time
  "ago.now": "just now",
  "ago.minute": ["{n} minute ago", "{n} minutes ago"],
  "ago.hour": ["{n} hour ago", "{n} hours ago"],
  "ago.day": ["{n} day ago", "{n} days ago"],
  "ago.month": ["{n} month ago", "{n} months ago"],
  "ago.year": ["{n} year ago", "{n} years ago"],

  // Statuses and kinds
  "pstatus.open": "Reported",
  "pstatus.notified": "Authority notified",
  "pstatus.acknowledged": "Acknowledged",
  "pstatus.fixed": "Fixed",
  "rstatus.processing": "Processing",
  "rstatus.done": "Recorded",
  "rstatus.no_pothole": "No pothole found",
  "rstatus.failed": "Failed",
  "rstatus.rejected": "Removed",
  "kind.city_corporation": "City corporation",
  "kind.cantonment_board": "Cantonment board",
  "kind.pourashava": "Pourashava",
  "kind.upazila_lged": "Upazila (LGED Upazila Engineer)",
  "kind.rhd": "Roads and Highways Department",
  "kind.division": "Division",
  "kind.district": "District",
  "kind.upazila": "Upazila / thana",
  "source.exif": "photo GPS",
  "source.device": "phone GPS",
  "source.manual": "set on the map",
  "source.video_meta": "video GPS",

  // Map home
  "home.search": "Search an area: Dhaka South, Savar, Sylhet…",
  "home.searchLabel": "Search an area",
  "home.clear": "Clear search",
  "home.searching": "Searching…",
  "home.noArea": "No matching area.",
  "home.counting": "Counting potholes…",
  "home.inArea": ["{n} pothole reported in this area", "{n} potholes reported in this area"],
  "home.authorityPage": "Authority page →",
  "home.ccApprox": "City corporation boundary is approximate.",
  "home.noneInView": "No potholes reported in this view yet.",
  "home.inView": ["{n} pothole in view", "{n} potholes in view"],
  "home.latestInView": "Showing the latest {n} potholes in view",
  "map.last": "last {when}",
  "map.seePhotos": "See photos →",
  "map.radius": "20 ft around the pothole",

  // Sign in
  "signin.title": "Sign in",
  "signin.intro": "Signing in lets you report potholes and follow your reports. Browsing needs no account.",
  "signin.email": "Email",
  "signin.send": "Email me a sign-in link",
  "signin.sending": "Sending…",
  "signin.sent": "We sent a sign-in link to {email}. Open it on this device. If the email also shows a code, you can enter it here instead.",
  "signin.code": "6-digit code",
  "signin.verify": "Verify",
  "signin.otherEmail": "Use a different email",
  "signin.google": "Continue with Google",
  "signin.signingIn": "Signing you in…",
  "signin.tooMany": "Too many emails were sent recently. Wait a few minutes and try again.",
  "signin.badCode": "That code didn't work. Check it, or request a new email.",
  "signin.noEmail": "No email? Check spam, or tell us with the Feedback button.",

  // Report: choosing
  "report.title": "Report a pothole",
  "report.subtitle": "A photo or a short video, the spot on the map, and we do the rest.",
  "report.signInTitle": "Sign in to report a pothole",
  "report.signInText": "It takes one email. Your reports are linked to your account so you can follow them.",
  "report.takePhoto": "Take photo",
  "report.takePhotoText": "Opens your camera. Uses your current location.",
  "report.recordVideo": "Record video",
  "report.recordVideoText": "Walk past the pothole, up to {s} s. We pick the best frame.",
  "report.upload": "Upload",
  "report.uploadText": "A photo or video you already took. Uses its GPS if it has one.",
  "report.tips": "Stand close enough that the pothole fills part of the frame. Videos: up to {s} seconds and {mb} MB; only the best frame is kept, never the video.",
  "report.left": [" You can send {n} more report today.", " You can send {n} more reports today."],
  "report.limitReached": "You've sent {n} reports today, the daily limit. You can send more after midnight (Bangladesh time). Thank you for helping!",
  "report.videoTooBig": "That video is {mb} MB. Videos can be at most {max} MB: record a shorter clip.",
  "report.videoTooLong": "That video is {len} long. Videos can be at most {max} seconds: trim it or record a shorter clip.",
  // Report: reviewing
  "report.yourPhoto": "Your photo",
  "report.videoInfo": "{len} video · {mb} MB",
  "report.where": "Where is the pothole?",
  "report.src.exif": "From the photo's GPS",
  "report.src.device": "From your device",
  "report.src.manual": "Set on the map",
  "report.locating": "Getting your location…",
  "report.noLocPhoto": "This photo has no location.",
  "report.noLocVideo": "If the video has GPS we'll use it. Otherwise:",
  "report.useMyLocation": "Use my current location",
  "report.orTap": "or tap the map where the pothole is.",
  "report.videoGpsWins": "GPS stored in the video, if any, is used instead.",
  "report.weak": "Your location may be off by about {m} m. Drag the pin onto the pothole if it's in the wrong place.",
  "report.outside": "This spot is outside Bangladesh. RoadVision only covers roads in Bangladesh: move the pin if it's in the wrong place.",
  "report.tapHint": "Tap the map or drag the pin to correct the spot.",
  "report.send": "Send report",
  "report.anotherPhoto": "Choose another photo",
  "report.anotherVideo": "Choose another video",
  // Report: sending
  "report.uploadingPhoto": "Uploading your photo…",
  "report.uploadingVideo": "Uploading your video…",
  "report.checkingPhoto": "Checking your photo…",
  "report.checkingVideo": "Checking your video…",
  "report.keepOpen": " · keep this page open",
  "report.workingPhoto": "Running the image processing steps and pothole detection. This usually takes a few seconds.",
  "report.workingVideo": "Looking for potholes in up to 30 frames, then running every processing step on the best one. This can take up to a minute.",
  "report.locationIn": "Location is in {name}.",
  "report.slow": "This is taking longer than expected. Your report was saved; check My reports later.",
  // Report: result
  "report.thanks": "Thank you. Your report was recorded.",
  "report.found": ["{n} pothole found", "{n} potholes found"],
  "report.atInVideo": " at {t} in your video",
  "report.bestMatch": " · best match {p}%",
  "report.potholeRef": " · pothole #{id}",
  "report.noPotholePhoto": "No pothole was found in this photo, so nothing was reported. Try again from closer, with the pothole in the middle of the frame and in daylight.",
  "report.noPotholeVideo": "No pothole was found in this video, so nothing was reported. Try again from closer, with the pothole in the middle of the frame and in daylight.",
  "report.failed": "Processing failed. Please try again.",
  "report.seeSteps": "See every processing step",
  "report.seePothole": "See this pothole",
  "report.another": "Report another pothole",

  // Report page (pipeline viewer)
  "rv.notFound": "Report not found",
  "rv.notFoundText": "It may still be processing, may have found no pothole, or belongs to someone else. Signed in? Your own reports are listed under My reports.",
  "rv.title": "Pothole report",
  "rv.processing": "Still processing; this page updates by itself.",
  "rv.noPotholePhoto": "No pothole was found in this photo, so its images weren't stored.",
  "rv.noPotholeVideo": "No pothole was found in this video, so its images weren't stored.",
  "rv.notProcessed": "This report was not processed.",
  "rv.removed": "A moderator removed this report, and its images were deleted. It no longer appears on the map.",
  "rv.steps": "Processing steps",
  "rv.stepOf": "Step {i} of {n} · tap the image to zoom",
  "rv.step": "Step {i}",
  "rv.prev": "← Previous",
  "rv.next": "Next →",
  "rv.detections": "Detections",
  "rv.hover": "(hover to highlight)",
  "rv.confidence": "Confidence",
  "rv.imageArea": "Image area",
  "rv.compare": "Before and after",
  "rv.detected": "Detected",
  "rv.original": "Original",
  "rv.compareLabel": "Compare original and detected",
  "rv.close": "Close ✕",
  "rv.details": "Details",
  "rv.f.source": "Source",
  "rv.f.video": "{len} video",
  "rv.f.videoPlain": "Video",
  "rv.f.bestFrame": "best frame at {t}",
  "rv.f.videoNotKept": "(the video itself isn't kept)",
  "rv.f.potholesPhoto": "Potholes in photo",
  "rv.f.potholesFrame": "Potholes in frame",
  "rv.f.best": "Best confidence",
  "rv.f.area": "Damaged area",
  "rv.f.areaPhoto": "{p}% of the photo",
  "rv.f.areaFrame": "{p}% of the frame",
  "rv.f.location": "Location",
  "rv.f.authority": "Authority",
  "rv.f.size": "Processed size",
  "rv.f.time": "Processing time",
  "rv.f.model": "Model",
  "rv.mod.title": "Moderation",
  "rv.mod.only": "Only admins see this.",
  "rv.mod.reject": "Reject report…",
  "rv.mod.explain": "Rejecting hides this report everywhere and permanently deletes its images. If it is the only report of its pothole, the pothole disappears from the map too. This can't be undone.",
  "rv.mod.reason": "Reason (optional): test photo, not a road, duplicate…",
  "rv.mod.go": "Reject and delete images",
  "rv.mod.busy": "Rejecting…",
  "rv.own.title": "Your report",
  "rv.own.delete": "Delete this report…",
  "rv.own.explain": "This deletes the report and its images for good. If nobody else reported this pothole, it disappears from the map.",
  "rv.own.go": "Delete for good",
  "rv.own.busy": "Deleting…",
  "rv.own.deleted": "Your report was deleted.",

  // Pipeline stages
  "stage.original.title": "Original",
  "stage.original.op": "Uploaded photo",
  "stage.original.purpose": "The input to every step below. Each step runs on this photo independently, not on the previous step's output.",
  "stage.enhanced.title": "Enhancement",
  "stage.enhanced.op": "Histogram equalization",
  "stage.enhanced.purpose": "Spreads brightness over the full range, so the dark edges and shadows of a pothole stand out from the road.",
  "stage.restored.title": "Restoration",
  "stage.restored.op": "Gaussian blur",
  "stage.restored.purpose": "Smooths sensor noise and fine asphalt texture that would otherwise look like tiny cracks.",
  "stage.morphology.title": "Morphology",
  "stage.morphology.op": "Morphological closing",
  "stage.morphology.purpose": "Dilation then erosion: fills small dark gaps and thin cracks, leaving larger damaged regions as solid shapes.",
  "stage.segmented.title": "Segmentation",
  "stage.segmented.op": "Adaptive threshold",
  "stage.segmented.purpose": "Compares each pixel with its neighbourhood: locally darker areas, such as holes and their shadows, become white.",
  "stage.detected.title": "Detection",
  "stage.detected.op": "YOLO instance segmentation",
  "stage.detected.purpose": "The trained model finds each pothole: red shading is its outline, the green box and percentage its location and confidence.",

  // Pothole page
  "ph.notFound": "Pothole not found",
  "ph.notFoundText": "It may have been removed, or the link is wrong.",
  "ph.firstLatest": "first {first} · latest {latest}",
  "ph.approx": "Assigned from an approximate boundary.",
  "ph.location": "Location",
  "ph.gmaps": "Open in Google Maps",
  "ph.photos": "Photos within 20 ft",
  "ph.noPhotos": "No photos are visible for this spot.",
  "ph.offNote": "Phone locations can be off by several metres, so a nearby photo may show a neighbouring pothole.",
  "ph.match": "{p}% match",
  "ph.fromCentre": "{m} m from centre",
  "ph.fromVideo": "From a video",
  "ph.detectedAlt": "Detected pothole",

  // My reports
  "mine.title": "My reports",
  "mine.subtitle": "Everything you have reported, newest first, including photos where no pothole was found.",
  "mine.signIn": "Sign in to see the reports you have sent.",
  "mine.empty": "You haven't reported anything yet.",
  "mine.noImage": "no image",
  "mine.account": "Your account",
  "mine.deleteAccount": "Delete my account…",
  "mine.deleteExplain": "This permanently deletes your account and every report you sent, with all their images. Potholes that only you reported disappear from the map. This can't be undone.",
  "mine.deleteConfirm": "Type DELETE to confirm",
  "mine.deleteGo": "Delete my account and reports",
  "mine.deleting": "Deleting…",

  // Authority page
  "auth.notFound": "Authority not found",
  "auth.districtSuffix": "{name} district",
  "auth.website": "website",
  "auth.lastSummary": "Last summary emailed to this authority {ago} ({date}).",
  "auth.noSummaryYet": "No summary has been emailed yet. New potholes are included in the next daily summary.",
  "auth.notOn": "Email summaries to this authority aren't switched on yet: its contact details still have to be checked.",
  "auth.total": ["{n} report in total.", "{n} reports in total."],
  "auth.approx": "The boundary is approximate: it is built from the BBS thanas / upazilas that make up this area.",
  "auth.recent": "Most recent potholes",
  "auth.none": "No potholes reported here yet.",

  // Errors
  "err.title": "Something went wrong",
  "err.offline": "You seem to be offline. Check your connection and try again.",
  "err.text": "This page couldn't be shown. Trying again usually helps; if it keeps happening, the map still works.",
  "err.code": "Error code: {code}",
  "nf.title": "Page not found",
  "nf.text": "This address doesn't exist on RoadVision BD. The link may be mistyped, or the report may have been removed.",

  // Feedback
  "fb.title": "Send feedback",
  "fb.intro": "What worked, what didn't, what was confusing? Anything helps. Write in English or Bangla.",
  "fb.placeholder": "For example: the location was wrong, the upload got stuck, I couldn't find the button…",
  "fb.send": "Send",
  "fb.sending": "Sending…",
  "fb.thanks": "Thank you! Your feedback was sent.",
  "fb.anon": "You're not signed in, so we can't reply. That's fine.",

  // Install
  "pwa.install": "Install app",
  "pwa.iosHint": "To add RoadVision to your home screen: tap Share, then Add to Home Screen.",
} as const satisfies Record<string, Entry>;

export type Key = keyof typeof en;

const bn: Record<Key, Entry> = {
  "site.tagline": "রাস্তার গর্তের রিপোর্ট",
  "nav.myReports": "আমার রিপোর্ট",
  "nav.signIn": "সাইন ইন",
  "nav.signOut": "সাইন আউট",
  "nav.report": "রিপোর্ট",
  "nav.privacy": "গোপনীয়তা",
  "nav.feedback": "মতামত",
  "lang.switch": "English",
  "lang.switchLabel": "Show in English",
  "common.loading": "লোড হচ্ছে…",
  "common.backToMap": "← মানচিত্রে ফিরে যান",
  "common.map": "← মানচিত্র",
  "common.tryAgain": "আবার চেষ্টা করুন",
  "common.cancel": "বাতিল",
  "common.reportPothole": "গর্তের রিপোর্ট করুন",
  "common.openMap": "মানচিত্র খুলুন",
  "common.share": "শেয়ার করুন",
  "common.linkCopied": "লিংক কপি হয়েছে",
  "common.potholeN": "গর্ত #{id}",
  "common.reports": "{n}টি রিপোর্ট",
  "common.potholes": "{n}টি গর্ত",
  "common.responsibleAuthority": "দায়িত্বপ্রাপ্ত কর্তৃপক্ষ",
  "common.noImage": "ছবি নেই",
  "common.sessionEnded": "আপনার সেশন শেষ হয়ে গেছে। আবার সাইন ইন করুন।",

  "ago.now": "এইমাত্র",
  "ago.minute": "{n} মিনিট আগে",
  "ago.hour": "{n} ঘণ্টা আগে",
  "ago.day": "{n} দিন আগে",
  "ago.month": "{n} মাস আগে",
  "ago.year": "{n} বছর আগে",

  "pstatus.open": "রিপোর্ট করা হয়েছে",
  "pstatus.notified": "কর্তৃপক্ষকে জানানো হয়েছে",
  "pstatus.acknowledged": "কর্তৃপক্ষ গ্রহণ করেছে",
  "pstatus.fixed": "মেরামত হয়েছে",
  "rstatus.processing": "প্রক্রিয়া চলছে",
  "rstatus.done": "জমা হয়েছে",
  "rstatus.no_pothole": "কোনো গর্ত পাওয়া যায়নি",
  "rstatus.failed": "ব্যর্থ হয়েছে",
  "rstatus.rejected": "সরিয়ে ফেলা হয়েছে",
  "kind.city_corporation": "সিটি কর্পোরেশন",
  "kind.cantonment_board": "ক্যান্টনমেন্ট বোর্ড",
  "kind.pourashava": "পৌরসভা",
  "kind.upazila_lged": "উপজেলা (এলজিইডি উপজেলা প্রকৌশলী)",
  "kind.rhd": "সড়ক ও জনপথ অধিদপ্তর",
  "kind.division": "বিভাগ",
  "kind.district": "জেলা",
  "kind.upazila": "উপজেলা / থানা",
  "source.exif": "ছবির জিপিএস",
  "source.device": "ফোনের জিপিএস",
  "source.manual": "মানচিত্রে বসানো",
  "source.video_meta": "ভিডিওর জিপিএস",

  "home.search": "এলাকা খুঁজুন: ঢাকা দক্ষিণ, সাভার, সিলেট…",
  "home.searchLabel": "এলাকা খুঁজুন",
  "home.clear": "খোঁজা মুছুন",
  "home.searching": "খোঁজা হচ্ছে…",
  "home.noArea": "এই নামে কোনো এলাকা পাওয়া যায়নি।",
  "home.counting": "গর্ত গোনা হচ্ছে…",
  "home.inArea": "এই এলাকায় {n}টি গর্তের রিপোর্ট আছে",
  "home.authorityPage": "কর্তৃপক্ষের পাতা →",
  "home.ccApprox": "সিটি কর্পোরেশনের সীমানা আনুমানিক।",
  "home.noneInView": "মানচিত্রের এই অংশে এখনো কোনো গর্তের রিপোর্ট নেই।",
  "home.inView": "মানচিত্রের এই অংশে {n}টি গর্ত",
  "home.latestInView": "এই অংশের সর্বশেষ {n}টি গর্ত দেখানো হচ্ছে",
  "map.last": "সর্বশেষ {when}",
  "map.seePhotos": "ছবি দেখুন →",
  "map.radius": "গর্তের চারপাশে ২০ ফুট",

  "signin.title": "সাইন ইন",
  "signin.intro": "সাইন ইন করলে আপনি গর্তের রিপোর্ট করতে ও আপনার রিপোর্টগুলোর খবর রাখতে পারবেন। শুধু দেখার জন্য অ্যাকাউন্ট লাগে না।",
  "signin.email": "ইমেইল",
  "signin.send": "আমাকে সাইন-ইন লিংক পাঠান",
  "signin.sending": "পাঠানো হচ্ছে…",
  "signin.sent": "{email} ঠিকানায় একটি সাইন-ইন লিংক পাঠানো হয়েছে। এই ডিভাইসেই লিংকটি খুলুন। ইমেইলে কোড থাকলে সেটি এখানেও লিখতে পারেন।",
  "signin.code": "৬ অঙ্কের কোড",
  "signin.verify": "যাচাই করুন",
  "signin.otherEmail": "অন্য ইমেইল ব্যবহার করুন",
  "signin.google": "Google দিয়ে চালিয়ে যান",
  "signin.signingIn": "সাইন ইন হচ্ছে…",
  "signin.tooMany": "সম্প্রতি অনেক ইমেইল পাঠানো হয়েছে। কয়েক মিনিট অপেক্ষা করে আবার চেষ্টা করুন।",
  "signin.badCode": "কোডটি কাজ করেনি। আবার দেখে নিন, অথবা নতুন ইমেইল চান।",
  "signin.noEmail": "ইমেইল আসেনি? স্প্যাম ফোল্ডার দেখুন, অথবা \"মতামত\" বোতাম দিয়ে আমাদের জানান।",

  "report.title": "গর্তের রিপোর্ট করুন",
  "report.subtitle": "একটি ছবি বা ছোট ভিডিও আর মানচিত্রে জায়গাটি দিন, বাকিটা আমরা করব।",
  "report.signInTitle": "রিপোর্ট করতে সাইন ইন করুন",
  "report.signInText": "শুধু একটি ইমেইল লাগবে। আপনার রিপোর্টগুলো আপনার অ্যাকাউন্টে থাকবে, যাতে আপনি সেগুলোর খবর রাখতে পারেন।",
  "report.takePhoto": "ছবি তুলুন",
  "report.takePhotoText": "ক্যামেরা খুলবে। আপনার এখনকার অবস্থান ব্যবহার করা হবে।",
  "report.recordVideo": "ভিডিও করুন",
  "report.recordVideoText": "গর্তের পাশ দিয়ে হাঁটতে হাঁটতে ভিডিও করুন, সর্বোচ্চ {s} সেকেন্ড। সবচেয়ে ভালো ফ্রেমটি আমরা বেছে নেব।",
  "report.upload": "আপলোড",
  "report.uploadText": "আগে তোলা ছবি বা ভিডিও। তাতে জিপিএস থাকলে সেটিই ব্যবহার হবে।",
  "report.tips": "এমন দূরত্ব থেকে তুলুন যাতে গর্তটি ছবির একটা বড় অংশ জুড়ে থাকে। ভিডিও: সর্বোচ্চ {s} সেকেন্ড ও {mb} এমবি; শুধু সবচেয়ে ভালো ফ্রেমটি রাখা হয়, ভিডিও কখনো নয়।",
  "report.left": " আজ আপনি আরও {n}টি রিপোর্ট পাঠাতে পারবেন।",
  "report.limitReached": "আজ আপনি {n}টি রিপোর্ট পাঠিয়েছেন, এটাই দৈনিক সীমা। রাত ১২টার পর (বাংলাদেশ সময়) আবার পাঠাতে পারবেন। সাহায্যের জন্য ধন্যবাদ!",
  "report.videoTooBig": "ভিডিওটি {mb} এমবি। ভিডিও সর্বোচ্চ {max} এমবি হতে পারে: আরও ছোট ভিডিও করুন।",
  "report.videoTooLong": "ভিডিওটি {len} লম্বা। ভিডিও সর্বোচ্চ {max} সেকেন্ড হতে পারে: কেটে ছোট করুন বা নতুন করে ছোট ভিডিও করুন।",
  "report.yourPhoto": "আপনার ছবি",
  "report.videoInfo": "{len} ভিডিও · {mb} এমবি",
  "report.where": "গর্তটি কোথায়?",
  "report.src.exif": "ছবির জিপিএস থেকে",
  "report.src.device": "আপনার ডিভাইস থেকে",
  "report.src.manual": "মানচিত্রে বসানো",
  "report.locating": "আপনার অবস্থান খোঁজা হচ্ছে…",
  "report.noLocPhoto": "এই ছবিতে কোনো অবস্থান নেই।",
  "report.noLocVideo": "ভিডিওতে জিপিএস থাকলে সেটি ব্যবহার হবে। না থাকলে:",
  "report.useMyLocation": "আমার এখনকার অবস্থান ব্যবহার করুন",
  "report.orTap": "অথবা মানচিত্রে গর্তের জায়গায় ট্যাপ করুন।",
  "report.videoGpsWins": "ভিডিওতে জিপিএস থাকলে তার বদলে সেটি ব্যবহার হবে।",
  "report.weak": "আপনার অবস্থান প্রায় {m} মিটার এদিক-ওদিক হতে পারে। পিনটি ভুল জায়গায় থাকলে টেনে গর্তের ওপর বসান।",
  "report.outside": "এই জায়গাটি বাংলাদেশের বাইরে। RoadVision শুধু বাংলাদেশের রাস্তার জন্য: পিনটি ভুল জায়গায় থাকলে সরিয়ে দিন।",
  "report.tapHint": "জায়গা ঠিক করতে মানচিত্রে ট্যাপ করুন বা পিনটি টেনে সরান।",
  "report.send": "রিপোর্ট পাঠান",
  "report.anotherPhoto": "অন্য ছবি বেছে নিন",
  "report.anotherVideo": "অন্য ভিডিও বেছে নিন",
  "report.uploadingPhoto": "আপনার ছবি আপলোড হচ্ছে…",
  "report.uploadingVideo": "আপনার ভিডিও আপলোড হচ্ছে…",
  "report.checkingPhoto": "আপনার ছবি পরীক্ষা করা হচ্ছে…",
  "report.checkingVideo": "আপনার ভিডিও পরীক্ষা করা হচ্ছে…",
  "report.keepOpen": " · পাতাটি খোলা রাখুন",
  "report.workingPhoto": "ছবি প্রক্রিয়াকরণের ধাপগুলো ও গর্ত শনাক্তকরণ চলছে। সাধারণত কয়েক সেকেন্ড লাগে।",
  "report.workingVideo": "সর্বোচ্চ ৩০টি ফ্রেমে গর্ত খোঁজা হচ্ছে, তারপর সবচেয়ে ভালো ফ্রেমে সব ধাপ চালানো হবে। এক মিনিট পর্যন্ত লাগতে পারে।",
  "report.locationIn": "জায়গাটি {name}-এর আওতায়।",
  "report.slow": "প্রত্যাশার চেয়ে বেশি সময় লাগছে। আপনার রিপোর্ট সংরক্ষিত হয়েছে; পরে \"আমার রিপোর্ট\"-এ দেখে নিন।",
  "report.thanks": "ধন্যবাদ। আপনার রিপোর্ট জমা হয়েছে।",
  "report.found": "{n}টি গর্ত পাওয়া গেছে",
  "report.atInVideo": ", আপনার ভিডিওর {t}-এ",
  "report.bestMatch": " · সর্বোচ্চ মিল {p}%",
  "report.potholeRef": " · গর্ত #{id}",
  "report.noPotholePhoto": "এই ছবিতে কোনো গর্ত পাওয়া যায়নি, তাই কিছু রিপোর্ট করা হয়নি। আরও কাছ থেকে, দিনের আলোয়, গর্তটি ছবির মাঝখানে রেখে আবার চেষ্টা করুন।",
  "report.noPotholeVideo": "এই ভিডিওতে কোনো গর্ত পাওয়া যায়নি, তাই কিছু রিপোর্ট করা হয়নি। আরও কাছ থেকে, দিনের আলোয়, গর্তটি ফ্রেমের মাঝখানে রেখে আবার চেষ্টা করুন।",
  "report.failed": "প্রক্রিয়াকরণ ব্যর্থ হয়েছে। আবার চেষ্টা করুন।",
  "report.seeSteps": "প্রক্রিয়াকরণের প্রতিটি ধাপ দেখুন",
  "report.seePothole": "এই গর্তটি দেখুন",
  "report.another": "আরেকটি গর্তের রিপোর্ট করুন",

  "rv.notFound": "রিপোর্ট পাওয়া যায়নি",
  "rv.notFoundText": "হয়তো এখনো প্রক্রিয়া চলছে, কোনো গর্ত পাওয়া যায়নি, অথবা রিপোর্টটি অন্য কারও। সাইন ইন করা থাকলে আপনার নিজের রিপোর্টগুলো \"আমার রিপোর্ট\"-এ পাবেন।",
  "rv.title": "গর্তের রিপোর্ট",
  "rv.processing": "এখনো প্রক্রিয়া চলছে; পাতাটি নিজে থেকেই হালনাগাদ হবে।",
  "rv.noPotholePhoto": "এই ছবিতে কোনো গর্ত পাওয়া যায়নি, তাই ছবিগুলো সংরক্ষণ করা হয়নি।",
  "rv.noPotholeVideo": "এই ভিডিওতে কোনো গর্ত পাওয়া যায়নি, তাই ছবিগুলো সংরক্ষণ করা হয়নি।",
  "rv.notProcessed": "এই রিপোর্টটি প্রক্রিয়া করা যায়নি।",
  "rv.removed": "একজন মডারেটর এই রিপোর্টটি সরিয়ে দিয়েছেন এবং এর ছবিগুলো মুছে ফেলা হয়েছে। এটি আর মানচিত্রে দেখা যাবে না।",
  "rv.steps": "প্রক্রিয়াকরণের ধাপ",
  "rv.stepOf": "{n}টির মধ্যে {i} নম্বর ধাপ · বড় করে দেখতে ছবিতে ট্যাপ করুন",
  "rv.step": "ধাপ {i}",
  "rv.prev": "← আগের",
  "rv.next": "পরের →",
  "rv.detections": "শনাক্ত হওয়া গর্ত",
  "rv.hover": "(হাইলাইট করতে মাউস রাখুন)",
  "rv.confidence": "নিশ্চয়তা",
  "rv.imageArea": "ছবির অংশ",
  "rv.compare": "আগে ও পরে",
  "rv.detected": "শনাক্ত",
  "rv.original": "আসল",
  "rv.compareLabel": "আসল ও শনাক্ত ছবি তুলনা করুন",
  "rv.close": "বন্ধ করুন ✕",
  "rv.details": "বিস্তারিত",
  "rv.f.source": "উৎস",
  "rv.f.video": "{len} ভিডিও",
  "rv.f.videoPlain": "ভিডিও",
  "rv.f.bestFrame": "সবচেয়ে ভালো ফ্রেম {t}-এ",
  "rv.f.videoNotKept": "(ভিডিওটি রাখা হয় না)",
  "rv.f.potholesPhoto": "ছবিতে গর্ত",
  "rv.f.potholesFrame": "ফ্রেমে গর্ত",
  "rv.f.best": "সর্বোচ্চ নিশ্চয়তা",
  "rv.f.area": "ক্ষতিগ্রস্ত অংশ",
  "rv.f.areaPhoto": "ছবির {p}%",
  "rv.f.areaFrame": "ফ্রেমের {p}%",
  "rv.f.location": "অবস্থান",
  "rv.f.authority": "কর্তৃপক্ষ",
  "rv.f.size": "প্রক্রিয়াকৃত আকার",
  "rv.f.time": "প্রক্রিয়াকরণের সময়",
  "rv.f.model": "মডেল",
  "rv.mod.title": "মডারেশন",
  "rv.mod.only": "এটি শুধু অ্যাডমিনরা দেখতে পান।",
  "rv.mod.reject": "রিপোর্ট বাতিল করুন…",
  "rv.mod.explain": "বাতিল করলে রিপোর্টটি সব জায়গা থেকে লুকানো হবে এবং এর ছবিগুলো স্থায়ীভাবে মুছে যাবে। এটি গর্তটির একমাত্র রিপোর্ট হলে গর্তটিও মানচিত্র থেকে সরে যাবে। এটি আর ফেরানো যাবে না।",
  "rv.mod.reason": "কারণ (ঐচ্ছিক): পরীক্ষামূলক ছবি, রাস্তা নয়, একই রিপোর্ট দুবার…",
  "rv.mod.go": "বাতিল করুন ও ছবি মুছুন",
  "rv.mod.busy": "বাতিল করা হচ্ছে…",
  "rv.own.title": "আপনার রিপোর্ট",
  "rv.own.delete": "এই রিপোর্টটি মুছুন…",
  "rv.own.explain": "এতে রিপোর্টটি ও এর ছবিগুলো স্থায়ীভাবে মুছে যাবে। আর কেউ এই গর্তের রিপোর্ট না করে থাকলে এটি মানচিত্র থেকে সরে যাবে।",
  "rv.own.go": "স্থায়ীভাবে মুছুন",
  "rv.own.busy": "মোছা হচ্ছে…",
  "rv.own.deleted": "আপনার রিপোর্ট মুছে ফেলা হয়েছে।",

  "stage.original.title": "আসল ছবি",
  "stage.original.op": "আপলোড করা ছবি",
  "stage.original.purpose": "নিচের প্রতিটি ধাপের ইনপুট। প্রতিটি ধাপ আলাদাভাবে এই ছবির ওপর চলে, আগের ধাপের ফলাফলের ওপর নয়।",
  "stage.enhanced.title": "উন্নতকরণ",
  "stage.enhanced.op": "হিস্টোগ্রাম ইকুয়ালাইজেশন",
  "stage.enhanced.purpose": "উজ্জ্বলতাকে পুরো পরিসরে ছড়িয়ে দেয়, ফলে গর্তের অন্ধকার কিনারা ও ছায়া রাস্তা থেকে আলাদা হয়ে চোখে পড়ে।",
  "stage.restored.title": "পুনরুদ্ধার",
  "stage.restored.op": "গাউসিয়ান ব্লার",
  "stage.restored.purpose": "ক্যামেরার নয়েজ ও পিচের সূক্ষ্ম দানা মসৃণ করে, যা না হলে ছোট ছোট ফাটলের মতো দেখাত।",
  "stage.morphology.title": "মরফোলজি",
  "stage.morphology.op": "মরফোলজিক্যাল ক্লোজিং",
  "stage.morphology.purpose": "প্রথমে প্রসারণ, পরে সংকোচন: ছোট অন্ধকার ফাঁক ও সরু ফাটল ভরাট করে, বড় ক্ষতিগ্রস্ত অংশগুলোকে পূর্ণ আকারে রাখে।",
  "stage.segmented.title": "বিভাজন",
  "stage.segmented.op": "অ্যাডাপটিভ থ্রেশহোল্ড",
  "stage.segmented.purpose": "প্রতিটি পিক্সেলকে আশপাশের সঙ্গে তুলনা করে: আশপাশের চেয়ে বেশি অন্ধকার অংশ, যেমন গর্ত ও তার ছায়া, সাদা হয়ে যায়।",
  "stage.detected.title": "শনাক্তকরণ",
  "stage.detected.op": "YOLO ইনস্ট্যান্স সেগমেন্টেশন",
  "stage.detected.purpose": "প্রশিক্ষিত মডেলটি প্রতিটি গর্ত খুঁজে বের করে: লাল ছায়া তার সীমারেখা, সবুজ বাক্স ও শতাংশ তার অবস্থান ও নিশ্চয়তা।",

  "ph.notFound": "গর্তটি পাওয়া যায়নি",
  "ph.notFoundText": "হয়তো এটি সরিয়ে ফেলা হয়েছে, অথবা লিংকটি ভুল।",
  "ph.firstLatest": "প্রথম {first} · সর্বশেষ {latest}",
  "ph.approx": "আনুমানিক সীমানা থেকে নির্ধারিত।",
  "ph.location": "অবস্থান",
  "ph.gmaps": "Google Maps-এ খুলুন",
  "ph.photos": "২০ ফুটের মধ্যে তোলা ছবি",
  "ph.noPhotos": "এই জায়গার কোনো ছবি দেখা যাচ্ছে না।",
  "ph.offNote": "ফোনের অবস্থান কয়েক মিটার এদিক-ওদিক হতে পারে, তাই কাছের কোনো ছবিতে পাশের গর্তও থাকতে পারে।",
  "ph.match": "{p}% মিল",
  "ph.fromCentre": "কেন্দ্র থেকে {m} মিটার",
  "ph.fromVideo": "ভিডিও থেকে",
  "ph.detectedAlt": "শনাক্ত হওয়া গর্ত",

  "mine.title": "আমার রিপোর্ট",
  "mine.subtitle": "আপনার পাঠানো সব রিপোর্ট, নতুনগুলো আগে। যেসব ছবিতে গর্ত পাওয়া যায়নি সেগুলোও আছে।",
  "mine.signIn": "আপনার পাঠানো রিপোর্টগুলো দেখতে সাইন ইন করুন।",
  "mine.empty": "আপনি এখনো কোনো রিপোর্ট পাঠাননি।",
  "mine.noImage": "ছবি নেই",
  "mine.account": "আপনার অ্যাকাউন্ট",
  "mine.deleteAccount": "আমার অ্যাকাউন্ট মুছুন…",
  "mine.deleteExplain": "এতে আপনার অ্যাকাউন্ট এবং আপনার পাঠানো সব রিপোর্ট ও তাদের ছবি স্থায়ীভাবে মুছে যাবে। যেসব গর্তের রিপোর্ট শুধু আপনি করেছেন, সেগুলো মানচিত্র থেকে সরে যাবে। এটি আর ফেরানো যাবে না।",
  "mine.deleteConfirm": "নিশ্চিত করতে DELETE লিখুন",
  "mine.deleteGo": "আমার অ্যাকাউন্ট ও রিপোর্ট মুছুন",
  "mine.deleting": "মোছা হচ্ছে…",

  "auth.notFound": "কর্তৃপক্ষ পাওয়া যায়নি",
  "auth.districtSuffix": "{name} জেলা",
  "auth.website": "ওয়েবসাইট",
  "auth.lastSummary": "এই কর্তৃপক্ষকে সর্বশেষ সারাংশ ইমেইল করা হয়েছে {ago} ({date})।",
  "auth.noSummaryYet": "এখনো কোনো সারাংশ ইমেইল করা হয়নি। নতুন গর্তগুলো পরের দৈনিক সারাংশে যাবে।",
  "auth.notOn": "এই কর্তৃপক্ষকে ইমেইলে সারাংশ পাঠানো এখনো চালু হয়নি: তাদের যোগাযোগের তথ্য এখনো যাচাই করা বাকি।",
  "auth.total": "মোট {n}টি রিপোর্ট।",
  "auth.approx": "সীমানাটি আনুমানিক: এই এলাকার বিবিএস থানা / উপজেলাগুলো দিয়ে তৈরি।",
  "auth.recent": "সাম্প্রতিক গর্ত",
  "auth.none": "এখানে এখনো কোনো গর্তের রিপোর্ট নেই।",

  "err.title": "কিছু একটা সমস্যা হয়েছে",
  "err.offline": "মনে হচ্ছে আপনি অফলাইনে আছেন। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।",
  "err.text": "পাতাটি দেখানো যায়নি। আবার চেষ্টা করলে সাধারণত ঠিক হয়ে যায়; বারবার হলে মানচিত্রটি তবুও কাজ করবে।",
  "err.code": "ত্রুটির কোড: {code}",
  "nf.title": "পাতাটি পাওয়া যায়নি",
  "nf.text": "RoadVision BD-তে এই ঠিকানার কোনো পাতা নেই। লিংকটি হয়তো ভুল লেখা, অথবা রিপোর্টটি সরিয়ে ফেলা হয়েছে।",

  "fb.title": "মতামত পাঠান",
  "fb.intro": "কী ভালো কাজ করেছে, কী করেনি, কোথায় বুঝতে অসুবিধা হয়েছে? যেকোনো কথাই কাজে লাগবে। বাংলা বা ইংরেজি, যেকোনো ভাষায় লিখুন।",
  "fb.placeholder": "যেমন: অবস্থান ভুল দেখাচ্ছিল, আপলোড আটকে গিয়েছিল, বোতামটি খুঁজে পাইনি…",
  "fb.send": "পাঠান",
  "fb.sending": "পাঠানো হচ্ছে…",
  "fb.thanks": "ধন্যবাদ! আপনার মতামত পাঠানো হয়েছে।",
  "fb.anon": "আপনি সাইন ইন করেননি, তাই আমরা উত্তর দিতে পারব না। তাতে সমস্যা নেই।",

  "pwa.install": "অ্যাপ ইনস্টল করুন",
  "pwa.iosHint": "RoadVision হোম স্ক্রিনে রাখতে: শেয়ার বোতামে ট্যাপ করুন, তারপর \"Add to Home Screen\"।",
};

const DICTS: Record<Lang, Record<Key, Entry>> = { en, bn };

// --- Language choice (a tiny store shared by every component) -------------------------------

const STORAGE_KEY = "rv-lang";
const listeners = new Set<() => void>();

function readLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "bn") return saved;
  } catch {}
  return navigator.language?.toLowerCase().startsWith("bn") ? "bn" : "en";
}

export function setLang(lang: Lang) {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === STORAGE_KEY && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The current language. The server (and the first browser render) use English. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, readLang, () => "en");
}

// --- Translating ------------------------------------------------------------------------------

export type Vars = Record<string, string | number>;
export type T = ((key: Key, vars?: Vars) => string) & { lang: Lang; num: (n: number, digits?: number) => string };

export function makeT(lang: Lang): T {
  const locale = lang === "bn" ? "bn-BD" : "en-US";
  const formats = new Map<number, Intl.NumberFormat>();
  const num = (n: number, digits = 0) => {
    if (!formats.has(digits)) {
      formats.set(digits, new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false }));
    }
    return formats.get(digits)!.format(n);
  };
  const t = ((key: Key, vars?: Vars) => {
    const entry = DICTS[lang][key] ?? en[key];
    const text = typeof entry === "string" ? entry : vars?.n === 1 ? entry[0] : entry[1];
    if (!vars) return text;
    return text.replace(/\{(\w+)\}/g, (_, name: string) => {
      const v = vars[name];
      if (v === undefined) return `{${name}}`;
      return typeof v === "number" ? num(v, Number.isInteger(v) ? 0 : 1) : v;
    });
  }) as T;
  t.lang = lang;
  t.num = num;
  return t;
}

/** t() for the current language. */
export function useT(): T {
  const lang = useLang();
  return useMemo(() => makeT(lang), [lang]);
}

/** Bangla or English text inside server components: <Tr k="mine.title" /> */
export function Tr({ k, vars }: { k: Key; vars?: Vars }) {
  return useT()(k, vars);
}

/** "0:07" (Bangla digits in Bangla). */
export function clockT(t: T, seconds: number): string {
  const s = Math.round(seconds);
  return `${t.num(Math.floor(s / 60))}:${t.num(s % 60).padStart(2, t.num(0))}`;
}

/** "5 minutes ago" / "৫ মিনিট আগে". */
export function timeAgoT(t: T, iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  const units: [number, Key][] = [[86400 * 365, "ago.year"], [86400 * 30, "ago.month"], [86400, "ago.day"], [3600, "ago.hour"], [60, "ago.minute"]];
  for (const [secs, key] of units) if (s >= secs) return t(key, { n: Math.floor(s / secs) });
  return t("ago.now");
}

/** Dates in the reader's language. */
export function dateT(t: T, iso: string | Date, opts: Intl.DateTimeFormatOptions): string {
  return new Date(iso).toLocaleString(t.lang === "bn" ? "bn-BD" : undefined, opts);
}
