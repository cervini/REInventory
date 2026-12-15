// functions/index.js

const functions = require("firebase-functions");
const admin = require("firebase-admin");
const cors = require("cors")({origin: true});

admin.initializeApp();
const db = admin.firestore();

/**
 * HTTPS Cloud Function to permanently delete a user's account and all
 * associated Firestore data across the application.
 *
 * Deletes Firestore data BEFORE deleting the Firebase Auth user so that if
 * cleanup fails, the user can safely retry without leaving orphaned records.
 *
 * Cleans up:
 * - Campaigns owned by the user (recursively including inventories & bags).
 * - User's inventory & bags in campaigns joined as a player, plus membership.
 * - User's custom compendium (compendiums/{uid}/masterItems).
 * - User's profile document (users/{uid}).
 * - Firebase Auth user record (deleted last).
 */
exports.deleteUserAccount = functions.https.onRequest((req, res) => {
  cors(req, res, async () => {
    if (req.method !== "POST") {
      res.status(405).send({error: {message: "Method Not Allowed."}});
      return;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      console.error("No Firebase ID token in Authorization header.");
      res.status(401).send({
        error: {message: "Unauthorized: No token provided."},
      });
      return;
    }

    const idToken = authHeader.split("Bearer ")[1];
    let uid;
    try {
      const decodedToken = await admin.auth().verifyIdToken(idToken);
      uid = decodedToken.uid;
    } catch (error) {
      console.error("Failed to verify Firebase ID token:", error);
      res.status(401).send({
        error: {message: "Unauthorized: Invalid or expired token."},
      });
      return;
    }

    try {
      // 1. Recursively delete campaigns owned by the user
      //    (includes inventories and nested containers subcollections)
      const ownedCampaignsQuery = await db.collection("campaigns")
          .where("dmId", "==", uid).get();
      const ownedCampaignIds = new Set();

      for (const campaignDoc of ownedCampaignsQuery.docs) {
        ownedCampaignIds.add(campaignDoc.id);
        await db.recursiveDelete(campaignDoc.ref);
      }

      // 2. Remove the user's inventory (and nested containers) from campaigns
      //    where they were a player, and clean up campaign membership/layout
      const joinedCampaignsQuery = await db.collection("campaigns")
          .where("players", "array-contains", uid).get();

      for (const campaignDoc of joinedCampaignsQuery.docs) {
        if (ownedCampaignIds.has(campaignDoc.id)) continue;

        const inventoryDocRef = campaignDoc.ref
            .collection("inventories").doc(uid);
        await db.recursiveDelete(inventoryDocRef);

        await campaignDoc.ref.update({
          "players": admin.firestore.FieldValue.arrayRemove(uid),
          "layout.order": admin.firestore.FieldValue.arrayRemove(uid),
          [`layout.visible.${uid}`]: admin.firestore.FieldValue.delete(),
        });
      }

      // 3. Recursively delete the user's custom compendium
      await db.recursiveDelete(db.collection("compendiums").doc(uid));

      // 4. Delete the user's profile document
      await db.recursiveDelete(db.collection("users").doc(uid));

      // 5. Delete the Firebase Auth user LAST so retries work if step 1-4 fail
      await admin.auth().deleteUser(uid);

      res.status(200).send({
        data: {success: true, message: "Account deleted successfully."},
      });
    } catch (error) {
      console.error("Error during account deletion:", error);
      res.status(500).send({
        error: {message: "An internal error occurred."},
      });
    }
  });
});
