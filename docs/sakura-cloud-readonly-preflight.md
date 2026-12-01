# Cloud read-only preflight (operator runbook)

This is an optional operator tool, not a live app route or deployment authorization.
Use the Firebase Console to independently identify the dedicated synthetic-only Staging project. Confirm that it is not the school Production project. Use a locally authorized Google Application Default Credentials identity whose IAM permissions are limited to read-only access to the selected staging project (Firebase project/app read and Firestore document get). The Google API scope alone does not enforce read-only IAM.

Set GRADEFLOW_STAGING_CLOUD_READONLY=true and GRADEFLOW_VERIFIED_STAGING_PROJECT_ID to that independently confirmed project ID. Set the four NEXT_PUBLIC_STAGING_FIREBASE_* variables to the registered web app's project ID, API key, Auth domain, and app ID. Supply configuration through local environment only; do not commit it or copy service-account credentials from another branch. Do not run in Vercel or while emulator host variables are set.

Run from the reviewed checkout with Node 22 and dependencies installed:

    node --experimental-strip-types scripts/sakura-cloud-readonly-preflight.mjs

The script performs three GET requests: Firebase project metadata, registered web app configuration, then only the enabled field of portalConfig/student. Missing/denied/ambiguous data or an enabled portal stops the check. It prints only verification booleans, not credentials, web config or document contents. No writes, no student record reads, no rule deployment. CI uses mocked responses, never cloud credentials.

Official API references:
- https://firebase.google.com/docs/reference/firebase-management/rest/v1beta1/projects/get
- https://firebase.google.com/docs/reference/firebase-management/rest/v1beta1/projects.webApps/getConfig
- https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/get

Even a pass is not proof of deployed Firestore rules, synthetic-only data, effective IAM, Google sign-in, or Preview protection. Confirm these independently. Do not open the student gate or enable grade writing to make this check pass. Do not create a candidate deployment until exact SHA CI and branch-scoped Preview config are verified. Production, SGS and real score writes remain HOLD/OFF.
