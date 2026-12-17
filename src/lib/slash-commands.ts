// Ported from geevarghesekthomas84-sys/image-style-skill (MIT)
import { studioPromptPresets } from "@/lib/i18n"

export type SlashCommandItem = {
  command: string
  kind: "modifier" | "preset"
  category: string
  label?: string
  aspect?: string
  expansion: string
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    command: "streetphotography",
    kind: "preset",
    category: "preset",
    label: "Street Photography",
    expansion: studioPromptPresets.en[0],
  },
  {
    command: "vintagecozy",
    kind: "preset",
    category: "preset",
    label: "Vintage Cozy",
    expansion: studioPromptPresets.en[1],
  },
  {
    command: "cleaneditorial",
    kind: "preset",
    category: "preset",
    label: "Clean Editorial",
    expansion: studioPromptPresets.en[2],
  },
  {
    command: "matchattachment",
    kind: "preset",
    category: "preset",
    label: "Match Attachment",
    expansion: studioPromptPresets.en[3],
  },
  {
    "command": "productshot",
    "kind": "preset",
    "category": "preset",
    "label": "Product hero shot",
    "aspect": "square",
    "expansion": "product photography, clean hero shot, clean background, commercial lighting, professional studio setup, controlled lighting, clean backdrop, soft diffused lighting, gentle shadows, flattering glow, shallow depth of field, sharp subject, blurred background, 85mm portrait framing, flattering compression, creamy background, tack-sharp focus on the subject, clean"
  },
  {
    "command": "linkedinheadshot",
    "kind": "preset",
    "category": "preset",
    "label": "Professional headshot",
    "aspect": "4:5",
    "expansion": "professional headshot, head and shoulders, professional studio setup, controlled lighting, clean backdrop, soft diffused lighting, gentle shadows, flattering glow, 85mm portrait framing, flattering compression, creamy background, aperture f/1.4, razor-thin focus plane, heavy background blur, natural, true-to-life color, nodeform, clean"
  },
  {
    "command": "albumcover",
    "kind": "preset",
    "category": "preset",
    "label": "Album cover art",
    "aspect": "square",
    "expansion": "cinematic look, movie-still composition, filmic lighting and color, dramatic lighting, strong contrast between light and shadow, centered composition, subject in the middle, visible film grain, analog texture, professionally color graded, cohesive palette"
  },
  {
    "command": "youtubethumb",
    "kind": "preset",
    "category": "preset",
    "label": "YouTube thumbnail",
    "aspect": "16:9",
    "expansion": "close-up shot, subject fills the frame, dramatic lighting, strong contrast between light and shadow, high contrast, deep blacks and bright highlights, vibrant saturated colors, tack-sharp focus on the subject"
  },
  {
    "command": "moviepost",
    "kind": "preset",
    "category": "preset",
    "label": "Movie poster",
    "aspect": "2:3",
    "expansion": "cinematic look, movie-still composition, filmic lighting and color, dramatic lighting, strong contrast between light and shadow, anamorphic cinematic look, widescreen framing, horizontal flares, oval bokeh, teal and orange color grade, visible film grain, analog texture"
  },
  {
    "command": "streetportrait",
    "kind": "preset",
    "category": "preset",
    "label": "Street portrait",
    "aspect": "3:2",
    "expansion": "Candid urban street portrait photography, 35mm lens: clean modern street art backdrop, tasteful graphic posters, subtle natural foliage, realistic shadows, balanced natural daylight color grading, and crisp documentary detail."
  },
  {
    "command": "foodhero",
    "kind": "preset",
    "category": "preset",
    "label": "Food hero shot",
    "aspect": "4:5",
    "expansion": "food photography, appetizing, styled plating, fresh textures, macro-scale close-focus detail, razor-thin focus, true-to-scale texture, natural window light, soft directional daylight, soft diffused lighting, gentle shadows, flattering glow, shallow depth of field, sharp subject, blurred background"
  },
  {
    "command": "realestate",
    "kind": "preset",
    "category": "preset",
    "label": "Real-estate interior",
    "aspect": "16:9",
    "expansion": "real estate photography, bright wide interiors, straight verticals, ultra-wide 14mm field of view, dramatic perspective stretch, natural window light, soft directional daylight, highly detailed, intricate fine details"
  },
  {
    "command": "fashioneditorial",
    "kind": "preset",
    "category": "preset",
    "label": "Fashion editorial",
    "aspect": "4:5",
    "expansion": "high-fashion photography, styled wardrobe, runway-grade polish, editorial photography, polished magazine-style composition, dramatic lighting, strong contrast between light and shadow, 85mm portrait framing, flattering compression, creamy background, professionally color graded, cohesive palette"
  },
  {
    "command": "cyberpunkcity",
    "kind": "preset",
    "category": "preset",
    "label": "Cyberpunk city",
    "aspect": "21:9",
    "expansion": "cyberpunk, neon-drenched dystopian city, high-tech low-life, rain and holograms, city at night, lit windows, streetlights, urban glow, rainy night, wet reflective surfaces, glowing lights in rain, vivid neon lights, glowing signs, colorful light spill, anamorphic cinematic look, widescreen framing, horizontal flares, oval bokeh"
  },
  {
    "command": "epicfantasy",
    "kind": "preset",
    "category": "preset",
    "label": "Epic fantasy scene",
    "aspect": "16:9",
    "expansion": "fantasy world, magical, epic imaginative setting, matte painting, grand cinematic environment, god rays, visible beams of light through atmosphere, wide-angle perspective, expansive field of view, highly detailed, intricate fine details"
  },
  {
    "command": "portraitpro",
    "kind": "preset",
    "category": "preset",
    "label": "Pro portrait",
    "aspect": "3:4",
    "expansion": "portrait photograph, subject-centered, flattering framing, 85mm portrait framing, flattering compression, creamy background, aperture f/1.4, razor-thin focus plane, heavy background blur, soft diffused lighting, gentle shadows, flattering glow, beautiful bokeh, creamy out-of-focus highlights, natural, true-to-life color, nodeform"
  },
  {
    "command": "couplepro",
    "kind": "preset",
    "category": "preset",
    "label": "Couple portrait",
    "aspect": "4:5",
    "expansion": "couple portrait of two adults close together, natural connection and warmth, romantic mood, tender glances, soft intimacy, candid, unposed natural moment, 85mm portrait framing, flattering compression, creamy background, soft diffused lighting, gentle shadows, flattering glow, golden hour, warm low-angle sunlight, long soft shadows, natural, true-to-life color, nodeform"
  },
  {
    "command": "weddingclassic",
    "kind": "preset",
    "category": "preset",
    "label": "Classic wedding photo",
    "aspect": "3:2",
    "expansion": "wedding photograph, bride and groom in formal wedding attire, celebratory mood, 50mm field of view, natural human-eye perspective, soft diffused lighting, gentle shadows, flattering glow, natural, true-to-life color, professionally color graded, cohesive palette, nodeform, clean"
  },
  {
    "command": "socialpost",
    "kind": "preset",
    "category": "preset",
    "label": "Social media post",
    "aspect": "square",
    "expansion": "vibrant saturated colors, tack-sharp focus on the subject, highly detailed, intricate fine details, clean, notext"
  },
  {
    "command": "petportrait",
    "kind": "preset",
    "category": "preset",
    "label": "Pet portrait",
    "aspect": "4:5",
    "expansion": "pet photography, animal portrait, expressive eyes, soft natural light, 85mm portrait framing, flattering compression, creamy background, beautiful bokeh, creamy out-of-focus highlights, soft diffused lighting, gentle shadows, flattering glow, natural, true-to-life color, tack-sharp focus on the subject"
  },
  {
    "command": "concertshot",
    "kind": "preset",
    "category": "preset",
    "label": "Concert photo",
    "aspect": "16:9",
    "expansion": "concert photography, stage lighting, crowd energy, live performance, high-speed capture, frozen action mid-motion, crisp detail, dramatic lighting, strong contrast between light and shadow, vibrant saturated colors, visible film grain, analog texture"
  },
  {
    "command": "vintagefilm",
    "kind": "preset",
    "category": "preset",
    "label": "Vintage film look",
    "aspect": "3:2",
    "expansion": "shot on 35mm film, natural grain, organic color, visible film grain, analog texture, vintage aesthetic, aged look, muted nostalgic tones, desaturated, muted subdued colors, warm tones, golden amber hues"
  },
  {
    "command": "hdreal",
    "kind": "modifier",
    "category": "quality",
    "expansion": "HD, true-to-life realism, clean sharp detail"
  },
  {
    "command": "4k",
    "kind": "modifier",
    "category": "quality",
    "expansion": "4K resolution, ultra-sharp detail"
  },
  {
    "command": "8k",
    "kind": "modifier",
    "category": "quality",
    "expansion": "8K resolution, extreme fine detail"
  },
  {
    "command": "cinematic",
    "kind": "modifier",
    "category": "quality",
    "expansion": "cinematic look, movie-still composition, filmic lighting and color"
  },
  {
    "command": "ultrarealistic",
    "kind": "modifier",
    "category": "quality",
    "expansion": "ultra-realistic, indistinguishable from a real photograph"
  },
  {
    "command": "droneview",
    "kind": "modifier",
    "category": "angle",
    "expansion": "drone view, elevated aerial vantage point looking down at the scene"
  },
  {
    "command": "topdown",
    "kind": "modifier",
    "category": "angle",
    "expansion": "top-down view, seen from directly overhead looking straight down"
  },
  {
    "command": "highangle",
    "kind": "modifier",
    "category": "angle",
    "expansion": "high-angle shot, viewed from above looking down"
  },
  {
    "command": "lowangle",
    "kind": "modifier",
    "category": "angle",
    "expansion": "low-angle shot, viewed from below looking up, imposing perspective"
  },
  {
    "command": "sideview",
    "kind": "modifier",
    "category": "angle",
    "expansion": "side view, profile perspective"
  },
  {
    "command": "aerialview",
    "kind": "modifier",
    "category": "angle",
    "expansion": "aerial view from high altitude, wide sweeping scene"
  },
  {
    "command": "closeup",
    "kind": "modifier",
    "category": "angle",
    "expansion": "close-up shot, subject fills the frame"
  },
  {
    "command": "extremecloseup",
    "kind": "modifier",
    "category": "angle",
    "expansion": "extreme close-up, tiny details filling the frame"
  },
  {
    "command": "wideangle",
    "kind": "modifier",
    "category": "angle",
    "expansion": "wide-angle perspective, expansive field of view"
  },
  {
    "command": "fisheye",
    "kind": "modifier",
    "category": "angle",
    "expansion": "fisheye distortion, strong barrel curvature, ultra-wide curved view"
  },
  {
    "command": "pov",
    "kind": "modifier",
    "category": "angle",
    "expansion": "first-person point-of-view shot"
  },
  {
    "command": "overtheshoulder",
    "kind": "modifier",
    "category": "angle",
    "expansion": "over-the-shoulder shot, foreground shoulder framing the subject"
  },
  {
    "command": "birdseyeview",
    "kind": "modifier",
    "category": "angle",
    "expansion": "bird's-eye view, high overhead perspective"
  },
  {
    "command": "wormseyeview",
    "kind": "modifier",
    "category": "angle",
    "expansion": "worm's-eye view, from ground level looking steeply up"
  },
  {
    "command": "fog",
    "kind": "modifier",
    "category": "weather",
    "expansion": "thick atmospheric fog, low visibility, soft diffused depth"
  },
  {
    "command": "mist",
    "kind": "modifier",
    "category": "weather",
    "expansion": "light drifting mist, soft hazy atmosphere"
  },
  {
    "command": "rainynight",
    "kind": "modifier",
    "category": "weather",
    "expansion": "rainy night, wet reflective surfaces, glowing lights in rain"
  },
  {
    "command": "rain",
    "kind": "modifier",
    "category": "weather",
    "expansion": "steady rainfall, wet surfaces, raindrops"
  },
  {
    "command": "storm",
    "kind": "modifier",
    "category": "weather",
    "expansion": "violent storm, dark roiling clouds, lightning, wind"
  },
  {
    "command": "snow",
    "kind": "modifier",
    "category": "weather",
    "expansion": "falling snow, snow-covered surfaces, cold winter air"
  },
  {
    "command": "sunset",
    "kind": "modifier",
    "category": "light",
    "expansion": "sunset, warm orange-pink sky, low sun"
  },
  {
    "command": "sunrise",
    "kind": "modifier",
    "category": "light",
    "expansion": "sunrise, soft early light, gentle warm horizon glow"
  },
  {
    "command": "goldenhour",
    "kind": "modifier",
    "category": "light",
    "expansion": "golden hour, warm low-angle sunlight, long soft shadows"
  },
  {
    "command": "bluehour",
    "kind": "modifier",
    "category": "light",
    "expansion": "blue hour, deep blue twilight, cool ambient glow"
  },
  {
    "command": "moonlight",
    "kind": "modifier",
    "category": "light",
    "expansion": "moonlit scene, cool silvery light, deep night shadows"
  },
  {
    "command": "neonlights",
    "kind": "modifier",
    "category": "light",
    "expansion": "vivid neon lights, glowing signs, colorful light spill"
  },
  {
    "command": "cyberpunk",
    "kind": "modifier",
    "category": "style",
    "expansion": "cyberpunk, neon-drenched dystopian city, high-tech low-life, rain and holograms"
  },
  {
    "command": "darkmoody",
    "kind": "modifier",
    "category": "light",
    "expansion": "dark and moody, deep shadows, low-key brooding atmosphere"
  },
  {
    "command": "softlighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "soft diffused lighting, gentle shadows, flattering glow"
  },
  {
    "command": "dramaticlighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "dramatic lighting, strong contrast between light and shadow"
  },
  {
    "command": "rimlight",
    "kind": "modifier",
    "category": "light",
    "expansion": "rim light outlining the subject's edges"
  },
  {
    "command": "backlight",
    "kind": "modifier",
    "category": "light",
    "expansion": "backlit subject, glowing edges, light from behind"
  },
  {
    "command": "godrays",
    "kind": "modifier",
    "category": "light",
    "expansion": "god rays, visible beams of light through atmosphere"
  },
  {
    "command": "volumetriclight",
    "kind": "modifier",
    "category": "light",
    "expansion": "volumetric lighting, light beams in hazy air"
  },
  {
    "command": "studio",
    "kind": "modifier",
    "category": "light",
    "expansion": "professional studio setup, controlled lighting, clean backdrop"
  },
  {
    "command": "filmgrain",
    "kind": "modifier",
    "category": "lens",
    "expansion": "visible film grain, analog texture"
  },
  {
    "command": "anamorphic",
    "kind": "modifier",
    "category": "lens",
    "expansion": "anamorphic cinematic look, widescreen framing, horizontal flares, oval bokeh"
  },
  {
    "command": "bokeh",
    "kind": "modifier",
    "category": "lens",
    "expansion": "beautiful bokeh, creamy out-of-focus highlights"
  },
  {
    "command": "shallowdepth",
    "kind": "modifier",
    "category": "lens",
    "expansion": "shallow depth of field, sharp subject, blurred background"
  },
  {
    "command": "motionblur",
    "kind": "modifier",
    "category": "lens",
    "expansion": "motion blur, sense of speed and movement"
  },
  {
    "command": "longexposure",
    "kind": "modifier",
    "category": "lens",
    "expansion": "long exposure, light streaks, smooth flowing water or motion trails"
  },
  {
    "command": "freezeaction",
    "kind": "modifier",
    "category": "lens",
    "expansion": "high-speed capture, frozen action mid-motion, crisp detail"
  },
  {
    "command": "vintage",
    "kind": "modifier",
    "category": "era",
    "expansion": "vintage aesthetic, aged look, muted nostalgic tones"
  },
  {
    "command": "retro",
    "kind": "modifier",
    "category": "era",
    "expansion": "retro style, throwback design and colors"
  },
  {
    "command": "oldmoney",
    "kind": "modifier",
    "category": "style",
    "expansion": "old money aesthetic, understated heritage elegance, classic tailoring, refined interiors"
  },
  {
    "command": "luxury",
    "kind": "modifier",
    "category": "style",
    "expansion": "luxury, opulent materials, premium high-end finish"
  },
  {
    "command": "minimalist",
    "kind": "modifier",
    "category": "style",
    "expansion": "minimalist, clean composition, few elements, lots of space"
  },
  {
    "command": "editorial",
    "kind": "modifier",
    "category": "style",
    "expansion": "editorial photography, polished magazine-style composition"
  },
  {
    "command": "fashion",
    "kind": "modifier",
    "category": "style",
    "expansion": "high-fashion photography, styled wardrobe, runway-grade polish"
  },
  {
    "command": "streetstyle",
    "kind": "modifier",
    "category": "style",
    "expansion": "street style photography, candid urban fashion"
  },
  {
    "command": "magazinecover",
    "kind": "modifier",
    "category": "style",
    "expansion": "magazine cover layout, strong hero subject, space for masthead and headlines"
  },
  {
    "command": "polaroid",
    "kind": "modifier",
    "category": "film",
    "expansion": "Polaroid instant photo look, white border, soft faded colors"
  },
  {
    "command": "disposablecamera",
    "kind": "modifier",
    "category": "film",
    "expansion": "candid flash snapshot, harsh direct flash, grainy, imperfect framing, 1990s snapshot look"
  },
  {
    "command": "35mmfilm",
    "kind": "modifier",
    "category": "film",
    "expansion": "shot on 35mm film, natural grain, organic color"
  },
  {
    "command": "instantphoto",
    "kind": "modifier",
    "category": "film",
    "expansion": "instant photo, soft focus, washed colors, nostalgic frame"
  },
  {
    "command": "underwater",
    "kind": "modifier",
    "category": "scene",
    "expansion": "underwater scene, light rays from the surface, floating particles, blue-green tint"
  },
  {
    "command": "space",
    "kind": "modifier",
    "category": "scene",
    "expansion": "outer space, stars, deep cosmic void"
  },
  {
    "command": "desert",
    "kind": "modifier",
    "category": "scene",
    "expansion": "vast desert, dunes, arid light, heat haze"
  },
  {
    "command": "forest",
    "kind": "modifier",
    "category": "scene",
    "expansion": "dense forest, tall trees, dappled light"
  },
  {
    "command": "mountains",
    "kind": "modifier",
    "category": "scene",
    "expansion": "majestic mountain range, rugged peaks, epic scale"
  },
  {
    "command": "beach",
    "kind": "modifier",
    "category": "scene",
    "expansion": "sandy beach, ocean waves, coastal light"
  },
  {
    "command": "futuristic",
    "kind": "modifier",
    "category": "scene",
    "expansion": "futuristic design, advanced technology, sleek forms"
  },
  {
    "command": "fantasy",
    "kind": "modifier",
    "category": "scene",
    "expansion": "fantasy world, magical, epic imaginative setting"
  },
  {
    "command": "scifi",
    "kind": "modifier",
    "category": "scene",
    "expansion": "science fiction, advanced technology, otherworldly design"
  },
  {
    "command": "nightcity",
    "kind": "modifier",
    "category": "scene",
    "expansion": "city at night, lit windows, streetlights, urban glow"
  },
  {
    "command": "noir",
    "kind": "modifier",
    "category": "style",
    "expansion": "film noir, high-contrast black and white, hard shadows, moody"
  },
  {
    "command": "detective",
    "kind": "modifier",
    "category": "style",
    "expansion": "hard-boiled detective vibe, trench coat, smoky office, rainy streets"
  },
  {
    "command": "samurai",
    "kind": "modifier",
    "category": "style",
    "expansion": "samurai, feudal Japan, traditional armor and katana"
  },
  {
    "command": "medieval",
    "kind": "modifier",
    "category": "style",
    "expansion": "medieval setting, castles, stone, period clothing"
  },
  {
    "command": "postapocalyptic",
    "kind": "modifier",
    "category": "scene",
    "expansion": "post-apocalyptic wasteland, ruins, overgrown decay, survival gear"
  },
  {
    "command": "superhero",
    "kind": "modifier",
    "category": "style",
    "expansion": "superhero, heroic pose, dynamic cape and costume, comic-epic lighting"
  },
  {
    "command": "cityscape",
    "kind": "modifier",
    "category": "scene",
    "expansion": "sweeping cityscape, skyline, dense architecture"
  },
  {
    "command": "glassart",
    "kind": "modifier",
    "category": "material",
    "expansion": "glass art, translucent refractive forms, light passing through glass"
  },
  {
    "command": "chrome",
    "kind": "modifier",
    "category": "material",
    "expansion": "polished chrome, mirror-like metallic reflections"
  },
  {
    "command": "holographic",
    "kind": "modifier",
    "category": "material",
    "expansion": "holographic, iridescent shifting rainbow foil sheen"
  },
  {
    "command": "doubleexposure",
    "kind": "modifier",
    "category": "technique",
    "expansion": "double exposure, two images blended and overlaid"
  },
  {
    "command": "silhouette",
    "kind": "modifier",
    "category": "technique",
    "expansion": "silhouette, dark subject shape against bright background"
  },
  {
    "command": "reflection",
    "kind": "modifier",
    "category": "technique",
    "expansion": "prominent reflections, mirrored surfaces or water"
  },
  {
    "command": "mirror",
    "kind": "modifier",
    "category": "technique",
    "expansion": "mirror reflection, symmetrical mirrored composition"
  },
  {
    "command": "fire",
    "kind": "modifier",
    "category": "effect",
    "expansion": "flames, fire, fiery orange glow"
  },
  {
    "command": "smoke",
    "kind": "modifier",
    "category": "effect",
    "expansion": "swirling smoke, wispy atmospheric plumes"
  },
  {
    "command": "glitch",
    "kind": "modifier",
    "category": "effect",
    "expansion": "digital glitch, RGB split, scan-line distortion"
  },
  {
    "command": "dreamcore",
    "kind": "modifier",
    "category": "style",
    "expansion": "dreamcore, surreal nostalgic liminal dreamlike atmosphere, soft haze"
  },
  {
    "command": "cottagecore",
    "kind": "modifier",
    "category": "style",
    "expansion": "cottagecore, rustic pastoral charm, wildflowers, linen, handmade warmth"
  },
  {
    "command": "darkacademia",
    "kind": "modifier",
    "category": "style",
    "expansion": "dark academia, old libraries, leather-bound books, moody scholarly elegance"
  },
  {
    "command": "steampunk",
    "kind": "modifier",
    "category": "style",
    "expansion": "steampunk, Victorian machinery, brass gears, copper pipes, analog dials"
  },
  {
    "command": "afrofuturism",
    "kind": "modifier",
    "category": "style",
    "expansion": "Afrofuturism, blending African heritage with futuristic technology and cosmic imagery"
  },
  {
    "command": "solarpunk",
    "kind": "modifier",
    "category": "style",
    "expansion": "solarpunk, green utopian future, living architecture, renewable energy, lush vegetation"
  },
  {
    "command": "vaporwave",
    "kind": "modifier",
    "category": "style",
    "expansion": "vaporwave, pastel neon gradients, Greek busts, retro digital aesthetic, magenta and cyan"
  },
  {
    "command": "brutalism",
    "kind": "modifier",
    "category": "style",
    "expansion": "brutalism, raw concrete, massive geometric forms, stark industrial aesthetic"
  },
  {
    "command": "artnouveau",
    "kind": "modifier",
    "category": "style",
    "expansion": "Art Nouveau, organic flowing curves, floral ornament, decorative elegance"
  },
  {
    "command": "artdeco",
    "kind": "modifier",
    "category": "style",
    "expansion": "Art Deco, geometric luxury, bold symmetry, gold and chrome accents"
  },
  {
    "command": "photorealistic",
    "kind": "modifier",
    "category": "quality",
    "expansion": "photorealistic, true-to-life"
  },
  {
    "command": "hyperrealistic",
    "kind": "modifier",
    "category": "quality",
    "expansion": "hyperrealistic, extreme lifelike detail beyond normal photography"
  },
  {
    "command": "rawphoto",
    "kind": "modifier",
    "category": "quality",
    "expansion": "RAW photo, unprocessed natural capture, realistic sensor look"
  },
  {
    "command": "professionalphotography",
    "kind": "modifier",
    "category": "quality",
    "expansion": "professional photography, expert composition, lighting and exposure"
  },
  {
    "command": "8ktextures",
    "kind": "modifier",
    "category": "quality",
    "expansion": "8K textures, intricate surface detail"
  },
  {
    "command": "highdetail",
    "kind": "modifier",
    "category": "quality",
    "expansion": "highly detailed, intricate fine details"
  },
  {
    "command": "sharpfocus",
    "kind": "modifier",
    "category": "quality",
    "expansion": "tack-sharp focus on the subject"
  },
  {
    "command": "crispdetails",
    "kind": "modifier",
    "category": "quality",
    "expansion": "crisp, clean, well-defined details"
  },
  {
    "command": "aigenerated",
    "kind": "modifier",
    "category": "quality",
    "expansion": "AI-generated, clean neural-network-rendered, artifact-free detail"
  },
  {
    "command": "naturalcolors",
    "kind": "modifier",
    "category": "color",
    "expansion": "natural, true-to-life color"
  },
  {
    "command": "colorgraded",
    "kind": "modifier",
    "category": "color",
    "expansion": "professionally color graded, cohesive palette"
  },
  {
    "command": "portrait",
    "kind": "modifier",
    "category": "portrait",
    "expansion": "portrait photograph, subject-centered, flattering framing"
  },
  {
    "command": "headshot",
    "kind": "modifier",
    "category": "portrait",
    "expansion": "professional headshot, head and shoulders"
  },
  {
    "command": "fullbody",
    "kind": "modifier",
    "category": "portrait",
    "expansion": "full-body shot, head to toe in frame"
  },
  {
    "command": "halfbody",
    "kind": "modifier",
    "category": "portrait",
    "expansion": "half-body shot, waist up"
  },
  {
    "command": "profileportrait",
    "kind": "modifier",
    "category": "portrait",
    "expansion": "profile portrait, side-facing head shot"
  },
  {
    "command": "candid",
    "kind": "modifier",
    "category": "portrait",
    "expansion": "candid, unposed natural moment"
  },
  {
    "command": "beautyshot",
    "kind": "modifier",
    "category": "portrait",
    "expansion": "beauty shot, flawless skin detail, polished lighting"
  },
  {
    "command": "environmentalportrait",
    "kind": "modifier",
    "category": "portrait",
    "expansion": "environmental portrait, subject shown in their meaningful surroundings"
  },
  {
    "command": "groupportrait",
    "kind": "modifier",
    "category": "portrait",
    "expansion": "group portrait, multiple people arranged naturally"
  },
  {
    "command": "facialdetail",
    "kind": "modifier",
    "category": "portrait",
    "expansion": "detailed face, visible skin texture, realistic eyes"
  },
  {
    "command": "macro",
    "kind": "modifier",
    "category": "macro",
    "expansion": "macro photography, extreme magnification"
  },
  {
    "command": "macrophoto",
    "kind": "modifier",
    "category": "macro",
    "expansion": "macro photo, close-focus fine detail"
  },
  {
    "command": "microscopic",
    "kind": "modifier",
    "category": "macro",
    "expansion": "microscopic view, cellular-scale detail"
  },
  {
    "command": "productmacro",
    "kind": "modifier",
    "category": "macro",
    "expansion": "product macro, extreme close-up of materials and craftsmanship"
  },
  {
    "command": "texturestudy",
    "kind": "modifier",
    "category": "macro",
    "expansion": "texture study, close look at surface patterns"
  },
  {
    "command": "abstractmacro",
    "kind": "modifier",
    "category": "macro",
    "expansion": "abstract macro, close-up forms and colors"
  },
  {
    "command": "naturemacro",
    "kind": "modifier",
    "category": "macro",
    "expansion": "nature macro, petals, leaves, dew in fine detail"
  },
  {
    "command": "insectmacro",
    "kind": "modifier",
    "category": "macro",
    "expansion": "insect macro, compound eyes, hairs, wings in detail"
  },
  {
    "command": "eyedetail",
    "kind": "modifier",
    "category": "macro",
    "expansion": "detailed eye close-up, iris texture, reflections"
  },
  {
    "command": "waterdroplets",
    "kind": "modifier",
    "category": "macro",
    "expansion": "water droplets, glistening beads, refraction"
  },
  {
    "command": "cinematiccolorgrading",
    "kind": "modifier",
    "category": "color",
    "expansion": "cinematic color grading, filmic contrast and palette"
  },
  {
    "command": "tealandorange",
    "kind": "modifier",
    "category": "color",
    "expansion": "teal and orange color grade"
  },
  {
    "command": "monochrome",
    "kind": "modifier",
    "category": "color",
    "expansion": "monochrome, single-hue palette"
  },
  {
    "command": "blackandwhite",
    "kind": "modifier",
    "category": "color",
    "expansion": "black and white, rich tonal range"
  },
  {
    "command": "desaturated",
    "kind": "modifier",
    "category": "color",
    "expansion": "desaturated, muted subdued colors"
  },
  {
    "command": "pastelcolors",
    "kind": "modifier",
    "category": "color",
    "expansion": "soft pastel color palette"
  },
  {
    "command": "vibrantcolors",
    "kind": "modifier",
    "category": "color",
    "expansion": "vibrant saturated colors"
  },
  {
    "command": "duotone",
    "kind": "modifier",
    "category": "color",
    "expansion": "duotone, two-color palette"
  },
  {
    "command": "colorpop",
    "kind": "modifier",
    "category": "color",
    "expansion": "selective color pop against muted surroundings"
  },
  {
    "command": "warmtones",
    "kind": "modifier",
    "category": "color",
    "expansion": "warm tones, golden amber hues"
  },
  {
    "command": "cooltones",
    "kind": "modifier",
    "category": "color",
    "expansion": "cool tones, blue-teal hues"
  },
  {
    "command": "highcontrast",
    "kind": "modifier",
    "category": "color",
    "expansion": "high contrast, deep blacks and bright highlights"
  },
  {
    "command": "lowcontrast",
    "kind": "modifier",
    "category": "color",
    "expansion": "low contrast, soft flat tonal range"
  },
  {
    "command": "overexposed",
    "kind": "modifier",
    "category": "color",
    "expansion": "overexposed, blown-out bright highlights, washed light"
  },
  {
    "command": "underexposed",
    "kind": "modifier",
    "category": "color",
    "expansion": "underexposed, dark crushed shadows, dim mood"
  },
  {
    "command": "softfocus",
    "kind": "modifier",
    "category": "lens",
    "expansion": "soft focus, dreamy gentle blur"
  },
  {
    "command": "lensflare",
    "kind": "modifier",
    "category": "lens",
    "expansion": "bright flare streaks of light across the frame, soft light bloom"
  },
  {
    "command": "sunflare",
    "kind": "modifier",
    "category": "lens",
    "expansion": "sun flare, bright sun starburst and glow"
  },
  {
    "command": "chromaticaberration",
    "kind": "modifier",
    "category": "lens",
    "expansion": "chromatic aberration, color fringing at edges"
  },
  {
    "command": "halation",
    "kind": "modifier",
    "category": "lens",
    "expansion": "halation, red-orange glow bleeding around bright highlights"
  },
  {
    "command": "prism",
    "kind": "modifier",
    "category": "lens",
    "expansion": "prism effect, rainbow light refraction, spectral color split"
  },
  {
    "command": "tiltblur",
    "kind": "modifier",
    "category": "lens",
    "expansion": "tilt blur, gradual focus falloff from center, dreamy edges"
  },
  {
    "command": "productphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "product photography, clean hero shot, clean background, commercial lighting"
  },
  {
    "command": "commercialphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "commercial photography, polished advertising quality"
  },
  {
    "command": "foodphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "food photography, appetizing, styled plating, fresh textures"
  },
  {
    "command": "architecturalphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "architectural photography, clean lines, precise perspective"
  },
  {
    "command": "automotivephotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "automotive photography, sleek car, glossy reflections, dynamic angle"
  },
  {
    "command": "jewelryphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "jewelry photography, sparkling gems, precise lighting, macro detail"
  },
  {
    "command": "watchphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "watch photography, crisp dial detail, metallic reflections"
  },
  {
    "command": "cosmeticphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "cosmetic photography, glossy products, clean luxury styling"
  },
  {
    "command": "realestatephotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "real estate photography, bright wide interiors, straight verticals"
  },
  {
    "command": "travelphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "travel photography, evocative destination scene, authentic atmosphere"
  },
  {
    "command": "documentary",
    "kind": "modifier",
    "category": "genre",
    "expansion": "documentary photography, honest unstaged storytelling"
  },
  {
    "command": "photojournalism",
    "kind": "modifier",
    "category": "genre",
    "expansion": "photojournalism, news-style raw real-moment capture"
  },
  {
    "command": "sportsphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "sports photography, peak action, fast shutter"
  },
  {
    "command": "wildlifephotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "wildlife photography, animal in natural habitat, shot from a distance with strong compression"
  },
  {
    "command": "landscapephotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "landscape photography, sweeping vista, deep depth of field"
  },
  {
    "command": "astrophotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "astrophotography, crisp stars, night sky detail"
  },
  {
    "command": "underwaterphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "underwater photography, clear water, natural blue light"
  },
  {
    "command": "aerialphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "aerial photography, high-altitude vantage point"
  },
  {
    "command": "nightphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "night photography, low light, long exposure, artificial lights"
  },
  {
    "command": "dronephotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "drone photography, elevated aerial perspective, sweeping landscape"
  },
  {
    "command": "concertphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "concert photography, stage lighting, crowd energy, live performance"
  },
  {
    "command": "petphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "pet photography, animal portrait, expressive eyes, soft natural light"
  },
  {
    "command": "newbornphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "newborn photography, soft wrap, gentle pose, dreamy pastel tones"
  },
  {
    "command": "birthphotography",
    "kind": "modifier",
    "category": "genre",
    "expansion": "birth photography, raw emotional moment, intimate documentary"
  },
  {
    "command": "isometric",
    "kind": "modifier",
    "category": "composition",
    "expansion": "isometric view, 30-degree angled orthographic projection"
  },
  {
    "command": "orthographic",
    "kind": "modifier",
    "category": "composition",
    "expansion": "orthographic view, no perspective distortion"
  },
  {
    "command": "symmetrical",
    "kind": "modifier",
    "category": "composition",
    "expansion": "perfectly symmetrical composition"
  },
  {
    "command": "asymmetrical",
    "kind": "modifier",
    "category": "composition",
    "expansion": "asymmetrical, balanced off-center composition"
  },
  {
    "command": "centeredcomposition",
    "kind": "modifier",
    "category": "composition",
    "expansion": "centered composition, subject in the middle"
  },
  {
    "command": "ruleofthirds",
    "kind": "modifier",
    "category": "composition",
    "expansion": "rule of thirds composition"
  },
  {
    "command": "leadinglines",
    "kind": "modifier",
    "category": "composition",
    "expansion": "leading lines drawing the eye to the subject"
  },
  {
    "command": "negativespace",
    "kind": "modifier",
    "category": "composition",
    "expansion": "generous negative space around the subject"
  },
  {
    "command": "framing",
    "kind": "modifier",
    "category": "composition",
    "expansion": "natural framing, subject framed by foreground elements"
  },
  {
    "command": "diagonalcomposition",
    "kind": "modifier",
    "category": "composition",
    "expansion": "diagonal composition, dynamic slanted lines"
  },
  {
    "command": "abstract",
    "kind": "modifier",
    "category": "art",
    "expansion": "abstract art, non-representational forms, color and shape"
  },
  {
    "command": "surrealism",
    "kind": "modifier",
    "category": "art",
    "expansion": "surrealism, dreamlike impossible imagery"
  },
  {
    "command": "minimalart",
    "kind": "modifier",
    "category": "art",
    "expansion": "minimal art, extreme simplicity and restraint"
  },
  {
    "command": "conceptart",
    "kind": "modifier",
    "category": "art",
    "expansion": "concept art, production-design style illustration"
  },
  {
    "command": "digitalpainting",
    "kind": "modifier",
    "category": "art",
    "expansion": "digital painting, painterly brushwork, rich detail"
  },
  {
    "command": "mattepainting",
    "kind": "modifier",
    "category": "art",
    "expansion": "matte painting, grand cinematic environment"
  },
  {
    "command": "oilpainting",
    "kind": "modifier",
    "category": "art",
    "expansion": "oil painting, thick brushstrokes, rich color blending"
  },
  {
    "command": "watercolor",
    "kind": "modifier",
    "category": "art",
    "expansion": "watercolor, translucent washes, soft bleeding edges"
  },
  {
    "command": "acrylicpainting",
    "kind": "modifier",
    "category": "art",
    "expansion": "acrylic painting, bold opaque color, visible brushwork"
  },
  {
    "command": "pencilsketch",
    "kind": "modifier",
    "category": "art",
    "expansion": "pencil sketch, graphite shading and hatching"
  },
  {
    "command": "charcoal",
    "kind": "modifier",
    "category": "art",
    "expansion": "charcoal drawing, smudged expressive tones"
  },
  {
    "command": "inkdrawing",
    "kind": "modifier",
    "category": "art",
    "expansion": "ink drawing, bold pen lines and hatching"
  },
  {
    "command": "lineart",
    "kind": "modifier",
    "category": "art",
    "expansion": "clean line art, outline-only, no fill"
  },
  {
    "command": "vectorart",
    "kind": "modifier",
    "category": "art",
    "expansion": "vector art, flat shapes, crisp edges, scalable"
  },
  {
    "command": "papercut",
    "kind": "modifier",
    "category": "art",
    "expansion": "papercut art, layered cut paper, depth shadows"
  },
  {
    "command": "collage",
    "kind": "modifier",
    "category": "art",
    "expansion": "collage, assembled mixed fragments and cutouts"
  },
  {
    "command": "mixedmedia",
    "kind": "modifier",
    "category": "art",
    "expansion": "mixed media, combined materials and techniques"
  },
  {
    "command": "pixelart",
    "kind": "modifier",
    "category": "art",
    "expansion": "pixel art, retro low-resolution sprites, limited palette"
  },
  {
    "command": "lowpoly",
    "kind": "modifier",
    "category": "art",
    "expansion": "low-poly, faceted geometric 3D surfaces"
  },
  {
    "command": "voxelart",
    "kind": "modifier",
    "category": "art",
    "expansion": "voxel art, cube-built 3D blocks"
  },
  {
    "command": "ukiyoe",
    "kind": "modifier",
    "category": "art",
    "expansion": "ukiyo-e, Japanese woodblock print, flat color, bold outlines, Edo-period style"
  },
  {
    "command": "comicbook",
    "kind": "modifier",
    "category": "art",
    "expansion": "comic book illustration, bold ink lines, halftone dots, dynamic panels"
  },
  {
    "command": "stainedglass",
    "kind": "modifier",
    "category": "art",
    "expansion": "stained glass, leaded glass segments, jewel-toned translucent color, backlit"
  },
  {
    "command": "graffiti",
    "kind": "modifier",
    "category": "art",
    "expansion": "graffiti art, spray paint, bold lettering, urban mural on concrete"
  },
  {
    "command": "claymation",
    "kind": "modifier",
    "category": "art",
    "expansion": "claymation, handcrafted clay figures, stop-motion texture, fingerprint detail"
  },
  {
    "command": "embroidery",
    "kind": "modifier",
    "category": "art",
    "expansion": "embroidery art, stitched thread on fabric, textile texture, handcrafted detail"
  },
  {
    "command": "3drender",
    "kind": "modifier",
    "category": "render",
    "expansion": "3D render, clean CGI"
  },
  {
    "command": "unrealengine",
    "kind": "modifier",
    "category": "render",
    "expansion": "Unreal Engine render, real-time photoreal game graphics"
  },
  {
    "command": "octanerender",
    "kind": "modifier",
    "category": "render",
    "expansion": "Octane render, high-end GPU path-traced look"
  },
  {
    "command": "raytracing",
    "kind": "modifier",
    "category": "render",
    "expansion": "ray tracing, accurate reflections and shadows"
  },
  {
    "command": "globalillumination",
    "kind": "modifier",
    "category": "render",
    "expansion": "global illumination, realistic bounced light"
  },
  {
    "command": "subsurfacescattering",
    "kind": "modifier",
    "category": "render",
    "expansion": "subsurface scattering, translucent skin, wax or leaf glow"
  },
  {
    "command": "ambientocclusion",
    "kind": "modifier",
    "category": "render",
    "expansion": "ambient occlusion, soft contact shadows in crevices"
  },
  {
    "command": "depthoffield",
    "kind": "modifier",
    "category": "render",
    "expansion": "depth of field, focused subject with blurred planes"
  },
  {
    "command": "physicallybasedrendering",
    "kind": "modifier",
    "category": "render",
    "expansion": "physically based rendering, realistic materials"
  },
  {
    "command": "isometric3d",
    "kind": "modifier",
    "category": "render",
    "expansion": "isometric 3D render, miniature diorama look"
  },
  {
    "command": "clayrender",
    "kind": "modifier",
    "category": "render",
    "expansion": "clay render, matte untextured sculpt look"
  },
  {
    "command": "wireframe",
    "kind": "modifier",
    "category": "render",
    "expansion": "wireframe, visible mesh edges"
  },
  {
    "command": "wireframe3d",
    "kind": "modifier",
    "category": "render",
    "expansion": "3D wireframe, glowing mesh model"
  },
  {
    "command": "glassmorphism",
    "kind": "modifier",
    "category": "material",
    "expansion": "glassmorphism, frosted translucent panels, blur, soft light borders"
  },
  {
    "command": "neumorphism",
    "kind": "modifier",
    "category": "material",
    "expansion": "neumorphism, soft extruded shapes, subtle inner and outer shadows"
  },
  {
    "command": "metallic",
    "kind": "modifier",
    "category": "material",
    "expansion": "metallic surfaces, shiny reflective metal"
  },
  {
    "command": "iridescent",
    "kind": "modifier",
    "category": "material",
    "expansion": "iridescent, color-shifting pearlescent sheen"
  },
  {
    "command": "translucent",
    "kind": "modifier",
    "category": "material",
    "expansion": "translucent materials, light passing softly through"
  },
  {
    "command": "crystalline",
    "kind": "modifier",
    "category": "material",
    "expansion": "crystalline, faceted crystals, refractive"
  },
  {
    "command": "liquidmetal",
    "kind": "modifier",
    "category": "material",
    "expansion": "liquid metal, flowing mercury-like chrome"
  },
  {
    "command": "bioluminescent",
    "kind": "modifier",
    "category": "effect",
    "expansion": "bioluminescent, glowing organisms, soft blue-green light in darkness"
  },
  {
    "command": "glowingeffects",
    "kind": "modifier",
    "category": "effect",
    "expansion": "glowing effects, luminous halos"
  },
  {
    "command": "particles",
    "kind": "modifier",
    "category": "effect",
    "expansion": "floating particles, drifting dust and motes"
  },
  {
    "command": "embers",
    "kind": "modifier",
    "category": "effect",
    "expansion": "glowing embers drifting upward"
  },
  {
    "command": "sparks",
    "kind": "modifier",
    "category": "effect",
    "expansion": "flying sparks, bright points of light"
  },
  {
    "command": "energywaves",
    "kind": "modifier",
    "category": "effect",
    "expansion": "energy waves, radiating pulses of power"
  },
  {
    "command": "lighttrails",
    "kind": "modifier",
    "category": "effect",
    "expansion": "light trails, streaking glowing paths"
  },
  {
    "command": "electricity",
    "kind": "modifier",
    "category": "effect",
    "expansion": "electric arcs, crackling lightning bolts"
  },
  {
    "command": "plasma",
    "kind": "modifier",
    "category": "effect",
    "expansion": "plasma, glowing ionized flowing energy"
  },
  {
    "command": "magicalglow",
    "kind": "modifier",
    "category": "effect",
    "expansion": "magical glow, enchanted luminous aura"
  },
  {
    "command": "rainbow",
    "kind": "modifier",
    "category": "effect",
    "expansion": "rainbow, full-spectrum arc of color"
  },
  {
    "command": "aurora",
    "kind": "modifier",
    "category": "effect",
    "expansion": "aurora, shimmering green and violet ribbons of light"
  },
  {
    "command": "stardust",
    "kind": "modifier",
    "category": "effect",
    "expansion": "stardust, sparkling cosmic glitter"
  },
  {
    "command": "shockwave",
    "kind": "modifier",
    "category": "effect",
    "expansion": "shockwave, radial blast wave, distortion ring"
  },
  {
    "command": "petals",
    "kind": "modifier",
    "category": "effect",
    "expansion": "flower petals drifting through the air, delicate and colorful"
  },
  {
    "command": "snowfall",
    "kind": "modifier",
    "category": "effect",
    "expansion": "gentle snowfall, soft white flakes drifting down"
  },
  {
    "command": "butterflies",
    "kind": "modifier",
    "category": "effect",
    "expansion": "butterflies in flight, delicate wings, natural movement"
  },
  {
    "command": "galaxy",
    "kind": "modifier",
    "category": "space",
    "expansion": "galaxy, spiral arms, billions of stars"
  },
  {
    "command": "nebula",
    "kind": "modifier",
    "category": "space",
    "expansion": "colorful nebula, glowing gas clouds"
  },
  {
    "command": "cosmicdust",
    "kind": "modifier",
    "category": "space",
    "expansion": "cosmic dust clouds, particle haze among stars"
  },
  {
    "command": "eclipse",
    "kind": "modifier",
    "category": "space",
    "expansion": "solar eclipse, glowing corona around dark disc"
  },
  {
    "command": "supernova",
    "kind": "modifier",
    "category": "space",
    "expansion": "supernova, explosive stellar burst"
  },
  {
    "command": "blackhole",
    "kind": "modifier",
    "category": "space",
    "expansion": "black hole, accretion disk, gravitational lensing"
  },
  {
    "command": "wormhole",
    "kind": "modifier",
    "category": "space",
    "expansion": "wormhole, warped spacetime tunnel"
  },
  {
    "command": "underwatercaustics",
    "kind": "modifier",
    "category": "light",
    "expansion": "underwater caustics, dancing light patterns"
  },
  {
    "command": "sunbeams",
    "kind": "modifier",
    "category": "light",
    "expansion": "sunbeams streaming through gaps"
  },
  {
    "command": "moonbeam",
    "kind": "modifier",
    "category": "light",
    "expansion": "moonbeam, silvery shaft of moonlight"
  },
  {
    "command": "candlelight",
    "kind": "modifier",
    "category": "light",
    "expansion": "candlelit, warm flickering glow"
  },
  {
    "command": "firelight",
    "kind": "modifier",
    "category": "light",
    "expansion": "firelit, warm orange flickering light"
  },
  {
    "command": "neonrimlight",
    "kind": "modifier",
    "category": "light",
    "expansion": "neon rim light, colorful glowing edge light"
  },
  {
    "command": "practicallighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "practical lighting from in-scene lamps and fixtures"
  },
  {
    "command": "threepointlighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "three-point lighting, key, fill and back light"
  },
  {
    "command": "chiaroscuro",
    "kind": "modifier",
    "category": "light",
    "expansion": "chiaroscuro, strong light-dark contrast, Renaissance drama"
  },
  {
    "command": "butterflylighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "butterfly lighting, light from above front, shadow under the nose"
  },
  {
    "command": "rembrandtlighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "Rembrandt lighting, triangle of light on the cheek"
  },
  {
    "command": "splitlighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "split lighting, half the face lit, half in shadow"
  },
  {
    "command": "looplighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "loop lighting, small nose shadow on the cheek"
  },
  {
    "command": "clamshelllighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "clamshell lighting, soft light from above and below"
  },
  {
    "command": "highkeylighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "high-key lighting, bright, minimal shadows"
  },
  {
    "command": "lowkeylighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "low-key lighting, dark, dominant shadows"
  },
  {
    "command": "silkylighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "silky smooth lighting, gentle gradient transitions"
  },
  {
    "command": "ambientlighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "ambient lighting, even natural environmental light"
  },
  {
    "command": "naturalwindowlight",
    "kind": "modifier",
    "category": "light",
    "expansion": "natural window light, soft directional daylight"
  },
  {
    "command": "overcastlighting",
    "kind": "modifier",
    "category": "light",
    "expansion": "overcast lighting, soft even cloud-diffused light"
  },
  {
    "command": "foggyforest",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "foggy forest, misty trees, quiet depth layers"
  },
  {
    "command": "tropicaljungle",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "dense tropical jungle, lush foliage, humid light"
  },
  {
    "command": "autumnforest",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "autumn forest, red-orange-gold leaves"
  },
  {
    "command": "cherryblossom",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "cherry blossoms in bloom, pink petals falling"
  },
  {
    "command": "frozenlake",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "frozen lake, cracked ice, cold stillness"
  },
  {
    "command": "volcaniclandscape",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "volcanic landscape, lava, ash, dark rock"
  },
  {
    "command": "waterfall",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "waterfall, cascading water, mist"
  },
  {
    "command": "coralreef",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "vibrant coral reef, tropical fish, clear water"
  },
  {
    "command": "saltflats",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "salt flats, vast white flat plain, mirror-like reflections"
  },
  {
    "command": "canyon",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "deep canyon, layered rock walls, dramatic light"
  },
  {
    "command": "northernlights",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "northern lights over a night landscape"
  },
  {
    "command": "starrysky",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "starry night sky, countless stars"
  },
  {
    "command": "milkyway",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "Milky Way arching across the night sky"
  },
  {
    "command": "desertnight",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "desert at night, cold starlit dunes"
  },
  {
    "command": "tropicalisland",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "tropical island, palms, turquoise water, white sand"
  },
  {
    "command": "coastline",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "rugged coastline, waves crashing on rocks"
  },
  {
    "command": "cliffside",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "cliffside, steep drop overlooking the sea or valley"
  },
  {
    "command": "lavenderfield",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "lavender field, purple rows to the horizon"
  },
  {
    "command": "wildflowermeadow",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "wildflower meadow, colorful blooms in tall grass"
  },
  {
    "command": "bambooforest",
    "kind": "modifier",
    "category": "landscape",
    "expansion": "bamboo forest, tall green stalks, filtered light"
  },
  {
    "command": "ancientruins",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "ancient ruins, weathered stone, overgrown history"
  },
  {
    "command": "abandonedbuilding",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "abandoned building, decay, peeling paint, broken windows"
  },
  {
    "command": "hauntedhouse",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "haunted house, eerie decrepit mansion, ominous mood"
  },
  {
    "command": "gothicarchitecture",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "gothic architecture, pointed arches, spires, ornate stone"
  },
  {
    "command": "brutalistarchitecture",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "brutalist architecture, raw concrete, massive geometry"
  },
  {
    "command": "modernarchitecture",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "modern architecture, clean lines, glass and steel"
  },
  {
    "command": "parametricarchitecture",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "parametric architecture, flowing algorithmic curves"
  },
  {
    "command": "futuristicinterior",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "futuristic interior, sleek high-tech space"
  },
  {
    "command": "luxuryinterior",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "luxury interior, premium materials, elegant decor"
  },
  {
    "command": "scandinavianinterior",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "Scandinavian interior, light wood, white, cozy minimalism"
  },
  {
    "command": "industrialdesign",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "industrial design, product form study, exposed materials"
  },
  {
    "command": "organicarchitecture",
    "kind": "modifier",
    "category": "architecture",
    "expansion": "organic architecture, building flowing with nature"
  },
  {
    "command": "floatingcity",
    "kind": "modifier",
    "category": "scene",
    "expansion": "floating city, structures suspended in the sky"
  },
  {
    "command": "undergroundcity",
    "kind": "modifier",
    "category": "scene",
    "expansion": "underground city, vast cavern metropolis"
  },
  {
    "command": "spacecolony",
    "kind": "modifier",
    "category": "scene",
    "expansion": "space colony, habitats on a distant world or orbit"
  },
  {
    "command": "alienplanet",
    "kind": "modifier",
    "category": "scene",
    "expansion": "alien planet, otherworldly terrain and sky"
  },
  {
    "command": "robotics",
    "kind": "modifier",
    "category": "scene",
    "expansion": "advanced robotics, mechanical joints, precision machines"
  },
  {
    "command": "mechdesign",
    "kind": "modifier",
    "category": "scene",
    "expansion": "mech design, giant armored piloted robot, hard-surface detail"
  },
  {
    "command": "cybernetic",
    "kind": "modifier",
    "category": "scene",
    "expansion": "cybernetic, human-machine fusion, implants"
  },
  {
    "command": "technologicaldystopia",
    "kind": "modifier",
    "category": "scene",
    "expansion": "technological dystopia, oppressive surveillance tech, grim megacity"
  },
  {
    "command": "14mm",
    "kind": "modifier",
    "category": "camera",
    "expansion": "ultra-wide 14mm field of view, dramatic perspective stretch"
  },
  {
    "command": "24mm",
    "kind": "modifier",
    "category": "camera",
    "expansion": "wide 24mm field of view, environmental context with natural perspective"
  },
  {
    "command": "35mm",
    "kind": "modifier",
    "category": "camera",
    "expansion": "35mm field of view, natural documentary perspective"
  },
  {
    "command": "50mm",
    "kind": "modifier",
    "category": "camera",
    "expansion": "50mm field of view, natural human-eye perspective"
  },
  {
    "command": "85mm",
    "kind": "modifier",
    "category": "camera",
    "expansion": "85mm portrait framing, flattering compression, creamy background"
  },
  {
    "command": "135mm",
    "kind": "modifier",
    "category": "camera",
    "expansion": "135mm look, strong background compression"
  },
  {
    "command": "200mm",
    "kind": "modifier",
    "category": "camera",
    "expansion": "200mm look, extreme background compression, isolated subject"
  },
  {
    "command": "f1.4",
    "kind": "modifier",
    "category": "camera",
    "expansion": "aperture f/1.4, razor-thin focus plane, heavy background blur"
  },
  {
    "command": "f2.8",
    "kind": "modifier",
    "category": "camera",
    "expansion": "aperture f/2.8, soft background separation"
  },
  {
    "command": "f8",
    "kind": "modifier",
    "category": "camera",
    "expansion": "aperture f/8, deep depth of field, edge-to-edge sharpness"
  },
  {
    "command": "tiltshift",
    "kind": "modifier",
    "category": "camera",
    "expansion": "tilt-shift look, miniature-scale effect, selective focus band"
  },
  {
    "command": "telephoto",
    "kind": "modifier",
    "category": "camera",
    "expansion": "long focal length compression, distant subject pulled close"
  },
  {
    "command": "macrolens",
    "kind": "modifier",
    "category": "camera",
    "expansion": "macro-scale close-focus detail, razor-thin focus, true-to-scale texture"
  },
  {
    "command": "dolly",
    "kind": "modifier",
    "category": "motion",
    "expansion": "slow dolly camera move toward the subject"
  },
  {
    "command": "pan",
    "kind": "modifier",
    "category": "motion",
    "expansion": "smooth horizontal pan across the scene"
  },
  {
    "command": "orbit",
    "kind": "modifier",
    "category": "motion",
    "expansion": "camera orbiting around the subject"
  },
  {
    "command": "handheld",
    "kind": "modifier",
    "category": "motion",
    "expansion": "handheld camera, subtle natural shake, documentary feel"
  },
  {
    "command": "tracking",
    "kind": "modifier",
    "category": "motion",
    "expansion": "tracking shot following the subject"
  },
  {
    "command": "zoomin",
    "kind": "modifier",
    "category": "motion",
    "expansion": "slow push-in zoom toward the subject"
  },
  {
    "command": "zoomout",
    "kind": "modifier",
    "category": "motion",
    "expansion": "slow pull-back revealing the wider scene"
  },
  {
    "command": "crane",
    "kind": "modifier",
    "category": "motion",
    "expansion": "crane shot rising over the scene"
  },
  {
    "command": "slowmotion",
    "kind": "modifier",
    "category": "motion",
    "expansion": "slow motion, fluid dramatic movement"
  },
  {
    "command": "timelapse",
    "kind": "modifier",
    "category": "motion",
    "expansion": "time-lapse, rapid passage of time, moving clouds and light"
  },
  {
    "command": "age20s",
    "kind": "modifier",
    "category": "subject",
    "expansion": "person in their twenties"
  },
  {
    "command": "age30s",
    "kind": "modifier",
    "category": "subject",
    "expansion": "person in their thirties"
  },
  {
    "command": "age40s",
    "kind": "modifier",
    "category": "subject",
    "expansion": "person in their forties"
  },
  {
    "command": "age50s",
    "kind": "modifier",
    "category": "subject",
    "expansion": "person in their fifties"
  },
  {
    "command": "elderly",
    "kind": "modifier",
    "category": "subject",
    "expansion": "elderly person, weathered expressive features"
  },
  {
    "command": "smile",
    "kind": "modifier",
    "category": "subject",
    "expansion": "warm natural smile"
  },
  {
    "command": "serious",
    "kind": "modifier",
    "category": "subject",
    "expansion": "serious focused expression"
  },
  {
    "command": "laughing",
    "kind": "modifier",
    "category": "subject",
    "expansion": "genuine laughter, joyful expression"
  },
  {
    "command": "thoughtful",
    "kind": "modifier",
    "category": "subject",
    "expansion": "thoughtful pensive expression"
  },
  {
    "command": "surprised",
    "kind": "modifier",
    "category": "subject",
    "expansion": "surprised wide-eyed expression"
  },
  {
    "command": "calm",
    "kind": "modifier",
    "category": "subject",
    "expansion": "calm serene expression"
  },
  {
    "command": "standing",
    "kind": "modifier",
    "category": "subject",
    "expansion": "standing pose"
  },
  {
    "command": "sitting",
    "kind": "modifier",
    "category": "subject",
    "expansion": "seated pose"
  },
  {
    "command": "walking",
    "kind": "modifier",
    "category": "subject",
    "expansion": "mid-stride walking pose"
  },
  {
    "command": "running",
    "kind": "modifier",
    "category": "subject",
    "expansion": "running, dynamic athletic motion"
  },
  {
    "command": "leaning",
    "kind": "modifier",
    "category": "subject",
    "expansion": "casually leaning pose"
  },
  {
    "command": "armscrossed",
    "kind": "modifier",
    "category": "subject",
    "expansion": "arms crossed, confident stance"
  },
  {
    "command": "lookingatcamera",
    "kind": "modifier",
    "category": "subject",
    "expansion": "looking directly at the camera"
  },
  {
    "command": "lookingaway",
    "kind": "modifier",
    "category": "subject",
    "expansion": "looking away from the camera, candid gaze"
  },
  {
    "command": "suit",
    "kind": "modifier",
    "category": "subject",
    "expansion": "tailored suit, sharp formal tailoring"
  },
  {
    "command": "casualwear",
    "kind": "modifier",
    "category": "subject",
    "expansion": "relaxed casual clothing"
  },
  {
    "command": "streetwear",
    "kind": "modifier",
    "category": "subject",
    "expansion": "contemporary streetwear outfit"
  },
  {
    "command": "traditionalwear",
    "kind": "modifier",
    "category": "subject",
    "expansion": "traditional cultural attire, rich fabric and detail"
  },
  {
    "command": "eveninggown",
    "kind": "modifier",
    "category": "subject",
    "expansion": "elegant evening gown, flowing fabric"
  },
  {
    "command": "uniform",
    "kind": "modifier",
    "category": "subject",
    "expansion": "crisp uniform, structured fit"
  },
  {
    "command": "longhair",
    "kind": "modifier",
    "category": "subject",
    "expansion": "long flowing hair"
  },
  {
    "command": "shorthair",
    "kind": "modifier",
    "category": "subject",
    "expansion": "short styled hair"
  },
  {
    "command": "curlyhair",
    "kind": "modifier",
    "category": "subject",
    "expansion": "natural curly hair"
  },
  {
    "command": "beard",
    "kind": "modifier",
    "category": "subject",
    "expansion": "well-groomed beard"
  },
  {
    "command": "sameface",
    "kind": "modifier",
    "category": "reference",
    "expansion": "keep the same face and identity as the attached reference image"
  },
  {
    "command": "samestyle",
    "kind": "modifier",
    "category": "reference",
    "expansion": "match the visual style of the attached reference image"
  },
  {
    "command": "samepose",
    "kind": "modifier",
    "category": "reference",
    "expansion": "match the pose of the attached reference image"
  },
  {
    "command": "samecomposition",
    "kind": "modifier",
    "category": "reference",
    "expansion": "match the composition and framing of the attached reference image"
  },
  {
    "command": "samecolors",
    "kind": "modifier",
    "category": "reference",
    "expansion": "match the color palette of the attached reference image"
  },
  {
    "command": "samelighting",
    "kind": "modifier",
    "category": "reference",
    "expansion": "match the lighting of the attached reference image"
  },
  {
    "command": "couple",
    "kind": "modifier",
    "category": "couple",
    "expansion": "couple portrait of two adults close together, natural connection and warmth"
  },
  {
    "command": "prewedding",
    "kind": "modifier",
    "category": "couple",
    "expansion": "pre-wedding photoshoot, romantic adult couple in elegant coordinated styling"
  },
  {
    "command": "engagement",
    "kind": "modifier",
    "category": "couple",
    "expansion": "engagement photo, adult couple celebrating, joyful intimacy, ring visible"
  },
  {
    "command": "wedding",
    "kind": "modifier",
    "category": "couple",
    "expansion": "wedding photograph, bride and groom in formal wedding attire, celebratory mood"
  },
  {
    "command": "anniversary",
    "kind": "modifier",
    "category": "couple",
    "expansion": "anniversary portrait of a long-married couple, deep familiarity and affection"
  },
  {
    "command": "romantic",
    "kind": "modifier",
    "category": "couple",
    "expansion": "romantic mood, tender glances, soft intimacy"
  },
  {
    "command": "holdinghands",
    "kind": "modifier",
    "category": "couple",
    "expansion": "couple holding hands, gentle connected gesture"
  },
  {
    "command": "embrace",
    "kind": "modifier",
    "category": "couple",
    "expansion": "couple in a gentle warm embrace"
  },
  {
    "command": "foreheadtouch",
    "kind": "modifier",
    "category": "couple",
    "expansion": "couple with foreheads touching, quiet tenderness"
  },
  {
    "command": "walkingtogether",
    "kind": "modifier",
    "category": "couple",
    "expansion": "couple walking together side by side, relaxed natural stride"
  },
  {
    "command": "dancingcouple",
    "kind": "modifier",
    "category": "couple",
    "expansion": "couple dancing together, flowing movement, joyful"
  },
  {
    "command": "laughingtogether",
    "kind": "modifier",
    "category": "couple",
    "expansion": "couple laughing together, genuine shared joy"
  },
  {
    "command": "backtoback",
    "kind": "modifier",
    "category": "couple",
    "expansion": "couple standing back to back, playful confident pose"
  },
  {
    "command": "candidcouple",
    "kind": "modifier",
    "category": "couple",
    "expansion": "candid couple moment, unposed natural interaction"
  },
  {
    "command": "silhouettecouple",
    "kind": "modifier",
    "category": "couple",
    "expansion": "couple silhouette against a bright sky, shared outline"
  },
  {
    "command": "sunsetcouple",
    "kind": "modifier",
    "category": "couple",
    "expansion": "couple at sunset, warm backlight, golden rim light on both"
  }
]

const COMMAND_MAP = new Map<string, SlashCommandItem>(
  SLASH_COMMANDS.map((item) => [item.command, item])
)

export function searchSlashCommands(query: string, limit = 12): SlashCommandItem[] {
  const q = query.trim().toLowerCase()
  if (!q) return SLASH_COMMANDS.slice(0, limit)
  const prefix: SlashCommandItem[] = []
  const contains: SlashCommandItem[] = []
  for (const item of SLASH_COMMANDS) {
    if (item.command.startsWith(q)) {
      prefix.push(item)
    } else if (
      item.command.includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.expansion.toLowerCase().includes(q)
    ) {
      contains.push(item)
    }
    if (prefix.length >= limit) break
  }
  return [...prefix, ...contains].slice(0, limit)
}

export function expandSlashCommands(input: string): { prompt: string; expandedCount: number } {
  const additions: string[] = []
  const seen = new Set<string>()
  let expandedCount = 0

  const cleaned = input.replace(/(^|\s)\/([a-z0-9-]+)(?=\s|$|[,.!?])/gi, (full, ws, rawName: string) => {
    const item = COMMAND_MAP.get(rawName.toLowerCase())
    if (!item) return full
    expandedCount += 1
    if (!seen.has(item.expansion)) {
      seen.add(item.expansion)
      additions.push(item.expansion)
    }
    return ws
  })

  if (expandedCount === 0) {
    return { prompt: input, expandedCount: 0 }
  }

  const baseText = cleaned.replace(/\s{2,}/g, " ").trim()
  const suffix = additions.join(", ")
  return {
    prompt: baseText ? `${baseText}, ${suffix}` : suffix,
    expandedCount,
  }
}
