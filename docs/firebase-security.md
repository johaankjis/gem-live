# Firebase security rules

Browser clients can reach two places in Firebase. Everything else is denied.

| Resource | Signed-in owner | Anyone else |
| --- | --- | --- |
| Firestore `users/{uid}/private/closetState` | Get, create, update, delete | Denied |
| Storage `wardrobe-source-images/{uid}/{itemId}.jpg` | Get, upload, replace, delete | Denied |
| Any other document or object | Denied | Denied |

The rules are in `firestore.rules` and `storage.rules`. `firebase.json` points to both and configures the local emulators. Nothing here has been deployed.

## Firestore

A saved closet must contain `items` (list), `outfits` (list) and `updatedAt` (string, at most 64 characters). A new document may contain only those fields. An update may change only those fields, so a stored document with an extra legacy field can still be saved and keeps that field.

Queries are denied, including for the owner. The app reads the document by its path.

Provider task ownership and quota records need no rule. The backend uses the Firebase Admin SDK, which bypasses rules, and the default denial covers every collection name it might choose. Do not store server data in `closetState`, because its owner can write to it.

## Storage

Uploads, replacements and metadata changes must all meet these limits:

- The file name is an item ID of 1 to 128 letters, digits, `_` or `-`, followed by `.jpg`.
- The content type is exactly `image/jpeg`.
- The size is between 1 byte and 10 MiB.

The owner can delete an image. Deletion has its own rule because a delete request carries no file to check. Listing a folder is denied.

Objects at the old flat path `wardrobe-source-images/{itemId}.jpg` have no verified owner, so browsers cannot read, replace or delete them through the rules. They are not modified. Moving them needs a separately approved migration.

### Upload requirements for the client

- Upload to `wardrobe-source-images/{uid}/{itemId}.jpg` using the signed-in user's ID.
- Convert the image to JPEG first. `uploadString` with a data URL takes the content type from that URL, so a PNG, WebP or HEIC data URL is rejected with `storage/unauthorized`.

## What the rules do not cover

- **Download URLs bypass the rules.** `getDownloadURL()` returns a link containing a token, and anyone with the link can fetch the image. The 3D provider relies on this. Treat the links as secrets and revoke the token if one leaks. This also applies to links already issued for legacy images.
- **Rules see the declared type, not the file contents.** A client can label other bytes as `image/jpeg`. Server code that processes an image must validate it.
- **Closet entries are not checked individually.** Rules cannot loop over a list, so readers must still normalize items and outfits. Firestore's 1 MiB document limit is the only bound on closet size, and items that embed image data URLs can reach it.
- **There is no limit on the number of uploads.** Rules bound each file, not a user's total storage.
- **Ownership depends on the sign-in providers enabled for the project.** If Firebase anonymous sign-in were enabled, those accounts would count as signed-in owners of their own data.

## Run the rule tests

The tests need Node 24, the installed dependencies, and Java 25 or newer, which firebase-tools 16 requires. They use the `demo-gem-live` project. Firebase treats `demo-` projects as local only, so no login or credentials are needed.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm exec firebase emulators:exec \
  --only firestore,storage \
  --project demo-gem-live \
  'node --import tsx --test "tests/firebase/*.rules.ts"'
```

The first run downloads the emulators, about 190 MB, to `~/.cache/firebase/emulators`. Set `FIREBASE_EMULATORS_PATH` to use another directory. Ports 8080, 9199, 4400, 4500 and 9150 must be free. The run leaves a `firestore-debug.log` file in the repository root, which should not be committed.

These files end in `.rules.ts` so that `pnpm test`, which matches `.test.ts`, does not run them without the emulators.

### Java without a system install

Download a Java 25 JRE archive for your platform from [Eclipse Temurin](https://adoptium.net/temurin/releases/?version=25), check its published SHA-256, and extract it to a temporary directory. Then set these variables in the shell that runs the tests:

```sh
export JAVA_HOME=/path/to/extracted/jre
export PATH="$JAVA_HOME/bin:$PATH"
```

## Before deploying

Deployment is outside Phase 1. Deploy these rules only after the client uses the per-user path and JPEG uploads, because the current flat-path upload is denied. Compare them with the rules live in the project first, since a deployment replaces those.
