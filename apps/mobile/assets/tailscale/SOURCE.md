Tailscale's mark (the nine-dot icon, without the wordmark), as Tailscale publishes it, unmodified.

- Source: Tailscale's media kit, `Tailscale_MediaKit_10-2025.zip` (13,745,661 bytes, SHA-256
  `42a53fa131597d3d0c82fb8d8accf13e83c83810b8c1ec86bc55bd9c622a5af6`), linked as "Brand Assets"
  from https://tailscale.com/press, downloaded 2026-11-29 from
  https://cdn.sanity.io/files/w77i7m8x/production/a426ba5f63316745e108a18a6dbbfed6970752fd.zip
- `Tailscale_icon_wht_rgb.svg` (from `Tailscale Logo/svg/Wht/`, for dark backgrounds), SHA-256
  `d5041ad5b4138b3f6bab58cb7e4f424f5871f1c767c4d475d271a7060c8c1886`
- `Tailscale_icon_blk_rgb.svg` (from `Tailscale Logo/svg/Blk/`, for light backgrounds), SHA-256
  `f809040e6675344eafa6945ebcdbba83d1d9503ea12281c0db3f6c6952bada63`
- The kit's Brand Toolkit (April 2025): the dark or light version by the background, proper
  contrast and no complex background, clear space of a dot and a half around the dots, and no
  smaller than 48×48 pixels.

`src/tailscale/TailscaleMark.tsx` draws these files' paths, fills and opacities as they are;
`tests/settings-tailscale-mark.test.tsx` checks both against the files and the hashes above.

Tailscale is a registered trademark of Tailscale Inc.
