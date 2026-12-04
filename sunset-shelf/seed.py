import json
from pathlib import Path


DEMO_INGREDIENTS = {
    "tomato-rigatoni": ["300 g rigatoni", "450 g cherry tomatoes", "3 tbsp olive oil", "3 cloves garlic",
                       "1 handful fresh basil", "Salt and black pepper", "Parmesan, to serve"],
    "lemon-ricotta-pancakes": ["150 g plain flour", "2 tsp baking powder", "1 tbsp sugar", "2 eggs", "150 g ricotta",
                              "120 ml milk", "Zest of 1 lemon", "Butter and blueberries, to serve"],
}


def upgrade_demo_recipes(db):
    examples = {
        "tomato-rigatoni": (3, [
            ("Rigatoni", "Grains & pasta", 300, "g", ""),
            ("Cherry tomatoes", "Vegetables", 450, "g", ""),
            ("Olive oil", "Oils & fats", 3, "tbsp", ""),
            ("Garlic", "Vegetables", 3, "cloves", "sliced"),
            ("Fresh basil", "Herbs & spices", 1, "handful", ""),
            ("Salt", "Herbs & spices", None, "", "to taste"),
            ("Black pepper", "Herbs & spices", None, "", "to taste"),
            ("Parmesan", "Dairy & eggs", None, "", "to serve"),
        ], ["Large pot", "Skillet"]),
        "lemon-ricotta-pancakes": (4, [
            ("Plain flour", "Baking", 150, "g", ""),
            ("Baking powder", "Baking", 2, "tsp", ""),
            ("Sugar", "Baking", 1, "tbsp", ""),
            ("Eggs", "Dairy & eggs", 2, "", ""),
            ("Ricotta", "Dairy & eggs", 150, "g", ""),
            ("Milk", "Dairy & eggs", 120, "ml", ""),
            ("Lemon", "Fruit", 1, "", "zest only"),
            ("Butter", "Dairy & eggs", None, "", "for the skillet"),
            ("Blueberries", "Fruit", None, "", "to serve"),
        ], ["Mixing bowls", "Skillet", "Whisk"]),
    }
    for entry_id, (servings, items, equipment) in examples.items():
        existing = [row["text"] for row in db.execute(
            "SELECT text FROM recipe_lines WHERE entry_id = ? AND kind = 'ingredient' ORDER BY position",
            (entry_id,),
        )]
        if existing == DEMO_INGREDIENTS[entry_id]:
            ingredients = [dict(zip(("name", "category", "amount", "unit", "note"), item)) for item in items]
            db.execute("INSERT OR IGNORE INTO recipe_details VALUES (?, ?, ?, ?)",
                       (entry_id, servings, json.dumps(ingredients), json.dumps(equipment)))


def seed(db):
    examples = [
        ("tomato-rigatoni", "recipe", "Burst tomato & basil rigatoni",
         "Jammy cherry tomatoes, plenty of basil, and a little reserved pasta water make a silky sauce in the time it takes to cook the rigatoni.",
         "Dinner", 25, None, None, "tomato-pasta.jpg", "Rigatoni with cherry tomatoes and fresh basil"),
        ("garden-of-small-things", "book", "The Garden of Small Things",
         "In this fictional sample review, a quiet story about a neglected garden becomes a study in starting again. The strongest chapters linger on the small routines that make a place feel like home.",
         "Fiction", None, "Eliza Rowan", 4, "book.jpg", "Rose-colored hardback on a stack of books"),
        ("lemon-ricotta-pancakes", "recipe", "Lemon ricotta pancakes",
         "Light, tender pancakes for a slow morning. Lemon zest keeps them bright, and a spoonful of berries is all they need on top.",
         "Breakfast", 30, None, None, "lemon-pancakes.jpg", "Lemon pancakes with blueberries on a plate"),
    ]
    for day, example in zip((3, 2, 1), examples):
        entry_id, kind, title, content, category, minutes, author, stars, file, alt = example
        date = f"2026-12-0{day} 09:00:00"
        db.execute(
            """INSERT INTO entries
            (id, kind, title, content, category, minutes, author, stars, updated_at, published_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (entry_id, kind, title, content, category, minutes, author, stars, date, date),
        )
        db.execute("INSERT INTO photos VALUES (?, ?, ?, ?, 0)", (entry_id, entry_id, entry_id, alt))
        data = (Path(__file__).parent / "web" / "assets" / file).read_bytes()
        db.execute("INSERT INTO photo_files VALUES (?, 'image/jpeg', ?)", (entry_id, data))

    recipes = {
        "tomato-rigatoni": (
            ["Cook the rigatoni in salted water according to the package. Save a mug of cooking water.",
             "Warm the oil in a skillet. Add the tomatoes and a pinch of salt, then cook until they blister and soften.",
             "Stir in the sliced garlic and cook for a minute. Crush some of the tomatoes with a spoon.",
             "Toss in the rigatoni with a splash of pasta water. Finish with torn basil, pepper, and Parmesan."],
        ),
        "lemon-ricotta-pancakes": (
            ["Whisk flour, baking powder, and sugar in a bowl.",
             "In a second bowl, whisk the eggs, ricotta, milk, and lemon zest.",
             "Fold the wet ingredients into the dry ingredients just until combined.",
             "Cook spoonfuls in a lightly buttered skillet over medium heat until golden on both sides. Serve with blueberries."],
        ),
    }
    for entry_id, (steps,) in recipes.items():
        db.executemany("INSERT INTO recipe_lines VALUES (?, ?, ?, ?)", [
            (entry_id, kind, position, line)
            for kind, lines in (("ingredient", DEMO_INGREDIENTS[entry_id]), ("step", steps))
            for position, line in enumerate(lines)
        ])
