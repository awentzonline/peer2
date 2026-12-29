"""Who is who: everybody on the trail, as the generator in tools/blender/human.py needs it.

The number of a pioneer is the `slot` in the rules; their names are in client/src/names.ts.
"""

from human import Human

BLUE, CREAM, RUST, OLIVE = "#5b7a94", "#c9b68c", "#a04a38", "#7b7f62"


def pioneer(number, woman=False, old=False, **traits):
    return Human.random(100 + number, woman=woman, old=old, **traits)


PIONEERS = [
    # The Boones: Ezra, Martha, Tillie
    pioneer(0, skin="#d9a07a", shirt=CREAM, vest="#6b4a2b", braces=None, scarf=None, hat="wide", beard="moustache", nose=0.95, fat=0.35),
    pioneer(1, skin="#e3b08a", woman=True, fat=0.8, bust=1, shirt=BLUE, skirt=BLUE, apron="#e6dcc4", hat="bonnet", cheeks=0.9),
    pioneer(2, skin="#e3b08a", woman=True, height=1.5, fat=0.15, eyes=1, hair="braids", hair_color="#a4602c", hat="none", ears=1),
    # Silas Crane, Old Amos, Widow Pratt
    pioneer(3, skin="#d9a07a", hair_color="#4a2f1a", hair="short", fat=0.45, muscle=1, height=1.92, jaw=1, chin=0.9, hat="cap", beard="stubble", head=1.05),
    pioneer(4, skin="#e3b08a", old=True, height=1.6, fat=0.05, beard="long", hair="fringe", hat="none", nose=1, missing_teeth=8, warts=5),
    pioneer(5, skin="#e3b08a", woman=True, old=True, fat=0.05, height=1.74, shirt="#3a3438", skirt="#3a3438", apron=None, nose=1, chin=1, hair="bun",
            hat="none", lids=0.6, warts=3),  # fmt: skip
    # The Hollises: Jed, Clara, Tom
    pioneer(6, skin="#e3b08a", fat=0.1, height=1.88, muscle=0.1, ears=1, hat="wide", chin=0, beard="none", braces="#3a3a44", vest=None, scarf=None),
    pioneer(7, skin="#e3b08a", woman=True, fat=0.3, shirt="#c98a3c", skirt="#c98a3c", hat="none", hair="long", brow=0.9),
    pioneer(8, skin="#e3b08a", hair_color="#c98f4a", fat=0.95, height=1.58, cheeks=1, hat="cap", shirt=OLIVE, beard="none", mouth=0.2),
    # The Lindqvists: Gus, Ingrid, Nils
    pioneer(9, fat=0.7, muscle=0.9, height=1.86, hair_color="#d8c080", beard="full", skin="#f0c8a8", hat="none", hair="fringe"),
    pioneer(10, woman=True, height=1.8, muscle=0.8, hair_color="#d8c080", hair="braids", skin="#f0c8a8", hat="none", jaw=0.9),
    pioneer(11, height=1.7, fat=0.05, hair_color="#d8c080", hair="short", skin="#f0c8a8", hat="none", beard="stubble", eyes=1),
    # Reverend Pike, Hattie Moss, Caleb Moss, Ruthie Moss
    pioneer(12, skin="#f0c8a8", old=True, fat=0.3, height=1.84, shirt="#221f22", trousers="#221f22", vest="#221f22", scarf="#efe6d2", braces=None,
            hat="top", hat_color="#1f1c1e", beard="none", brow=1, nose=0.9),  # fmt: skip
    pioneer(13, woman=True, old=True, fat=0.9, bust=1, skin="#6b4530", hat="bonnet", shirt="#7d4a5e", skirt="#7d4a5e"),
    pioneer(14, skin="#6b4530", hair_color="#2a1c14", muscle=0.8, hat="wide", beard="full", fat=0.3),
    pioneer(15, woman=True, skin="#8a5a3c", hair_color="#2a1c14", hair="bun", hat="none", fat=0.2, eyes=0.9),
    # The Doyles: Patrick, Nora, Finn
    pioneer(16, hair_color="#b0562a", beard="full", fat=0.85, skin="#f0c8a8", nose_width=1, nose=0.8, hat="cap", shirt="#7fa06a"),
    pioneer(17, woman=True, hair_color="#b0562a", hair="long", hat="none", skin="#f0c8a8", fat=0.25, mouth=1, missing_teeth=3),
    pioneer(18, hair_color="#b0562a", hair="short", beard="moustache", skin="#f0c8a8", height=1.62, fat=0.1, ears=1, hat="none"),
    # Doc Whitlow, Abigail Whitlow, Josiah Reed, Lucy Reed, Hank Tully
    pioneer(19, skin="#e3b08a", old=True, shirt="#efe6d2", vest="#54483a", braces=None, scarf=None, hat="top", beard="moustache", fat=0.6, lids=0.7),
    pioneer(20, skin="#e3b08a", woman=True, old=True, height=1.5, fat=0.6, hat="bonnet", warts=6, missing_teeth=9),
    pioneer(21, skin="#a9714d", hair_color="#2a1c14", hair="long", beard="none", hat="wide", scarf=RUST, vest=None, braces=None),
    pioneer(22, woman=True, skin="#c98f6a", height=1.58, hair="braids", hat="none", shirt="#d8b04a", skirt="#d8b04a", eyes=0.9),
    pioneer(23, skin="#d9a07a", fat=1, muscle=0.7, height=1.8, beard="stubble", hat="none", hair="none", braces="#6b1f1a", vest=None, scarf=None,
            shirt="#d8cdb4", missing_teeth=6),  # fmt: skip
]

BUCKSKIN = {"shirt": "#b98a52", "trousers": "#8a6238", "fringe": "#8f6535", "vest": None, "braces": None, "patches": 1}


def scout(seed, scarf, **traits):
    return Human.random(200 + seed, woman=False, old=False, **{**BUCKSKIN, "scarf": scarf, "hat": "coonskin", "fat": 0.3, **traits})


SCOUTS = [
    scout(1, None, beard="full", hair_color="#4a2f1a", muscle=0.8, skin="#d9a07a"),
    scout(2, "#3f6ea8", skin="#f0c8a8", beard="none", bust=0.7, hair="braids", hair_color="#a4602c", muscle=0.5, jaw=0.3, brow=0.3, height=1.7),
    scout(3, "#a8382c", beard="moustache", skin="#8a5a3c", hair_color="#2a1c14", hat="wide", muscle=0.7),
    scout(4, "#4f8a4a", beard="long", hair_color="#8c8880", hat="wide", fat=0.7),
    scout(5, "#7a4a9a", beard="none", bust=0.7, hair="long", hair_color="#2a1c14", skin="#a9714d", height=1.76, jaw=0.4),
    scout(6, "#d8a83a", beard="stubble", hair_color="#c98f4a", height=1.95, fat=0.1, nose=1),
]

BLACK = {"shirt": "#3a3438", "trousers": "#2a2a30", "hat": "wide", "hat_color": "#1f1c1e", "scarf": None, "braces": None}
BANDITS = [
    Human.random(300 + i, woman=False, old=False, **{**BLACK, "mask": mask, "vest": vest, "brow": 1, "beard": "none", "fat": fat})
    for i, (mask, vest, fat) in enumerate((("#a3281e", "#221f22", 0.2), ("#2f5a8a", "#4a2f1a", 0.9), ("#c9b68c", "#54201c", 0.05)))
]
