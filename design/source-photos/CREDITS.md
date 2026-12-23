# Source Photos

This folder holds full-resolution source photos for the landing page and app
textures. The image files stay out of Git because they are large; this file
records where each one came from so it can be downloaded again.

The full-resolution photos come from [Pexels](https://www.pexels.com/) under the
[Pexels License](https://www.pexels.com/license/): free to use, attribution
not required.

| Use | File | Size | Photographer | Source |
|---|---|---|---|---|
| Landing hero (light banana-leaf ridges) | `pexels-victoria-knyshova-177079167-12321610.jpg` | 3000 × 4000 | Victoria Knyshova | https://www.pexels.com/photo/12321610/ |
| Footer (dense leaf veins lit as circuit traces) | `pexels-amel-uzunovic-440739273-35451631.jpg` | 4037 × 6056 | Amel Uzunovic | https://www.pexels.com/photo/35451631/ |
| Alternate: dark banana-leaf ridges | `pexels-james-lee-932763-8148189.jpg` | 4000 × 6000 | James Lee | https://www.pexels.com/photo/8148189/ |
| Alternate: fiddle-leaf fig veins | `pexels-surya-prakash-1892195-8437290.jpg` | 2340 × 4160 | Surya Prakash | https://www.pexels.com/photo/8437290/ |
| Unused candidate: leaf veins | `pexels-kelly-2563471.jpg` | 3840 × 5760 | Kelly | https://www.pexels.com/photo/2563471/ |

`node scripts/export-landing-assets.mjs` exports the hero and footer photos
to `public/landing/` (2000 px wide, grayscale WebP) and renders the still
fallbacks and the Open Graph image from them with the landing shader. The app
header texture `public/textures/leaf-ridges-gray.webp` is a 2400 × 480 band
cropped from the hero photo (phase S2).

## Vegetable photos on the Seeds page (ADR-0090)

The app uses 240 px square WebP crops in `public/seeds/`, committed to Git. They
were cropped on 2026-12-23 from the preview sizes below (400 to 600 px wide).
CC0 and Pexels License photos need no attribution.

| File | License | Photographer | Source |
|---|---|---|---|
| `onion.webp` | CC0 | rawpixel | https://www.rawpixel.com/image/5966197/ripe-onion-white-background |
| `leek.webp` | Pexels | Larisa P. | https://www.pexels.com/photo/4965038/ |
| `broccoli.webp` | CC0 | rawpixel | https://www.rawpixel.com/image/5914374/image-public-domain-plant-green |
| `cabbage.webp` | Pexels | Markus Winkler | https://www.pexels.com/photo/13796758/ |
| `lettuce.webp` | Pexels | Beth Fitzpatrick | https://www.pexels.com/photo/38413473/ |
| `eggplant.webp` | CC0 | rawpixel | https://www.rawpixel.com/image/5965683/photo-image-background-public-domain-plant |
| `pepper.webp` | CC0 | rawpixel | https://www.rawpixel.com/image/5904062/photo-image-public-domain-plant-fruit |
| `tomato.webp` | CC0 | rawpixel | https://www.rawpixel.com/image/6030680/photo-image-background-public-domain-red |
| `cucumber.webp` | Pexels | kaboompics | https://www.pexels.com/photo/4203056/ |
| `zucchini.webp` | CC0 as published on Flickr | personalgraphic.official; whether the uploader took the photo is not confirmed | https://www.flickr.com/photos/198895458@N04/53097718863 |
