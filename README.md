# REInventory

*A modern, visual inventory management system for tabletop RPGs*

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Available-brightgreen)](https://reinventory.cervini.dev/)
[![Firebase](https://img.shields.io/badge/Firebase-Hosted-orange)](https://firebase.google.com/)
[![React](https://img.shields.io/badge/React-19+-blue)](https://reactjs.org/)
[![Status](https://img.shields.io/badge/Status-Maintenance%20Mode-blue)](#project-status)

> **Project Status:** REInventory is **feature-complete and in maintenance mode**. The hosted app at [reinventory.cervini.dev](https://reinventory.cervini.dev/) remains **free and online** for everyone, though new features are no longer actively planned. Well-scoped bug fixes and security PRs are still welcome, and you can export your data to JSON at any time or self-host your own instance below.

## Overview

REInventory transforms tedious inventory management into an engaging, visual experience for tabletop RPG players and Dungeon Masters. Drawing inspiration from classic video game inventory systems, it provides an intuitive drag-and-drop interface that makes organizing loot as satisfying as finding it.

This tool is perfect for **D&D 5e** and other TTRPG systems, whether you're playing online with platforms like Roll20 and Discord, or using digital tools to enhance in-person sessions.

![Visual Multi-Bag Canvas & Drag-and-Drop](./files/showcase-canvas.gif)

## Key Features

- **Visual Grid Inventory & Zoomable Canvas:** Organize items across multiple Tetris-style bags on an open canvas with seamless panning, zoom controls (`50%–175%`, Ctrl+scroll, and pinch-to-zoom), edge auto-panning while dragging, and smart collision detection.
- **Real-Time Multiplayer & Invite Links:** Share a campaign via a unique join code or a one-click invite link (`?join=<code>`). All inventory changes, loot piles, merchants, and transfers synchronize in real time.
- **Advanced Item Management:** Create detailed custom items, split stacks, equip items, duplicate items, reveal hidden magic properties as a DM, and track carrying capacity and coin pouches.
- **Item Compendium:** Speed up game prep by adding items from the global database or building your own library of custom items.
- **JSON Backups:** Export your character inventory (or entire campaign as a DM) to JSON at any time directly from the inventory toolbar.
- **Modern, Responsive UI & PWA:** Works on desktop and mobile with touch-friendly context menus and home-screen install support.

## Feature Showcase

### Shared Loot Piles, Merchants & Party Transfers

Reveal shared loot piles to the party, stock merchant shops that automatically deduct coin from a buyer's pouch on drag-and-drop, and send items directly between party members in real time.

![Shared Loot Piles, Merchants & Party Transfers](./files/showcase-loot-merchants.gif)

### Item Compendium & Custom Magic Items

Browse and filter the built-in D&D 5e compendium, or craft custom items complete with SVG icons, rarities, weapon/armor stats, and DM-only hidden magic properties you can reveal when a player identifies an item.

![Item Compendium & Custom Magic Items](./files/showcase-compendium-items.gif)

### Quick Campaign Setup, Starter Packs & Backups

Add characters with pre-stocked D&D 5e starter packs, invite players via a memorable three-word join code or one-click invite link, and export full JSON backups at any time.

![Campaign Setup, Starter Packs, Invite Links & JSON Backups](./files/showcase-campaigns-sharing.gif)

## How It Works

### For Players & Dungeon Masters

1. **Visit the App:** Go to **[reinventory.cervini.dev](https://reinventory.cervini.dev/)**.
2. **Create a Campaign (DMs):** Create a campaign to receive a unique join code and clickable invite link to share with your party.
3. **Join a Campaign (Players):** Open the invite link or enter the join code to create your character and pick an optional starter pack.
4. **Manage Inventory:** Everyone gets their own bag canvas, equipment drawer, floor tray, and wallet. DMs can manage all player inventories, shared loot piles, and merchants.

## Progressive Web App (PWA)

For a native app-like experience, you can install REInventory on your device's home screen:

- **Android (Chrome):** Open the site, tap the **menu (⋮)**, and select **"Install app"** or **"Add to Home screen"**.
- **iOS (Safari):** Open the site, tap the **Share** icon, and select **"Add to Home Screen"**.

## Technical Stack

- **Frontend:** React 19, Zustand, `@dnd-kit`, React Hot Toast
- **Backend & Hosting:** Firebase (Firestore, Authentication, Hosting, Cloud Functions)

## Self-Hosting & Local Development

You can run or host your own copy of REInventory on a free Firebase project in a few minutes:

```bash
# 1. Clone the repository
git clone https://github.com/Cervini/REInventory.git
cd REInventory

# 2. Install dependencies
npm install

# 3. Configure Firebase environment variables
cp .env.example .env
# Fill in your Firebase Web App config values in .env

# 4. Start the local development server
npm start
```

### Deploying to Your Own Firebase Project

1. Create a Firebase project and enable **Authentication** (Email/Password and/or Google; if using a custom domain, add it under **Authentication → Settings → Authorized domains**) and **Cloud Firestore**.
2. Install the Firebase CLI (`npm install -g firebase-tools`), sign in (`firebase login`), and point `.firebaserc` to your project ID.
3. Deploy Firestore security rules:
   ```bash
   firebase deploy --only firestore:rules
   ```
4. Build and deploy the web app:
   ```bash
   npm run build
   firebase deploy --only hosting
   ```
5. *(Optional — requires Blaze plan)* Deploy the account-deletion Cloud Function:
   ```bash
   cd functions && npm install && cd ..
   firebase deploy --only functions
   ```

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

## Links

- **Live Application:** [reinventory.cervini.dev](https://reinventory.cervini.dev/)
- **GitHub Repository:** [github.com/Cervini/REInventory](https://github.com/Cervini/REInventory)
- **Issues:** [GitHub Issues](https://github.com/Cervini/REInventory/issues)

---

**Made with 🍬🍬🍬 by [Simone Cervini](https://github.com/Cervini)**
