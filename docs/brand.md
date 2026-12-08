# App logo

This is the MadAcorns product logo: two cartoon acorns and the wordmark. It is the app's own brand, on the header, the sign-in page, the browser icon, and link previews.

It is not a workspace logo. Those are the files a family member uploads on Handles and the app draws onto a post. Nothing in this folder is that feature.

The live site is [www.madacorns.com](https://www.madacorns.com).

## Files

The original drawing is `public/brand/madacorns-logo-original.jpg`. Everything else is made from it:

- `madacorns-logo.png` and `madacorns-logo.webp` — acorns and wordmark, trimmed, with the paper removed. Eye whites and the steam puff stay. The holes in the letters are clear.
- `madacorns-mark.png` — the acorns only, cropped above the wordmark.
- `madacorns-header.png` and `madacorns-header.webp` — the same acorns beside the wordmark, so the top bar can stay short. The page uses the WebP.
- `og.png` — 1200×630 share image, logo centered on white.
- `icon-32.png`, `icon-48.png` — browser icons. `apple-icon.png` is 180×180 on white. `icon-192.png` and `icon-512.png` are the home-screen icons.
- `src/app/favicon.ico` — the tab icon (16, 32, and 48).

The header links home. The sign-in page shows the stacked logo above the form. Share cards use `NEXT_PUBLIC_SITE_URL` as their address. When that variable is empty, they use `https://www.madacorns.com`.

## Rebuild

Replace `public/brand/madacorns-logo-original.jpg`, then from the repo root:

```
npm run brand:assets
```

That runs `scripts/build-brand-assets.mjs` with the `sharp` package already in the app. Commit the original and the files the script writes, including `src/lib/brand-logo.ts` (the pixel sizes).
