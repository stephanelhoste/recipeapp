import os
import sqlite3
import json
from flask import Flask, request, jsonify, render_template, g

app = Flask(__name__)

DATABASE = os.environ.get('DATABASE_PATH', '/data/recipes.db')
UPLOAD_FOLDER = os.environ.get('UPLOAD_FOLDER', '/data/uploads')

# ── DB helpers ────────────────────────────────────────────────────────────────

def get_db():
    db = getattr(g, '_database', None)
    if db is None:
        os.makedirs(os.path.dirname(DATABASE), exist_ok=True)
        db = g._database = sqlite3.connect(DATABASE)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA journal_mode=WAL")
        db.execute("PRAGMA foreign_keys=ON")
    return db

@app.teardown_appcontext
def close_connection(exception):
    db = getattr(g, '_database', None)
    if db is not None:
        db.close()

def init_db():
    db = get_db()
    db.executescript("""
        CREATE TABLE IF NOT EXISTS recipes (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            title       TEXT    NOT NULL,
            description TEXT,
            category    TEXT,
            cuisine     TEXT,
            servings    REAL    NOT NULL DEFAULT 4,
            prep_time   INTEGER,
            cook_time   INTEGER,
            image_url   TEXT,
            notes       TEXT,
            created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS ingredients (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            recipe_id  INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
            name       TEXT    NOT NULL,
            quantity   REAL,
            unit       TEXT,
            section    TEXT    DEFAULT '',
            sort_order INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS steps (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            recipe_id   INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
            step_number INTEGER NOT NULL,
            section     TEXT    DEFAULT '',
            instruction TEXT    NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tags (
            id   INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE
        );

        CREATE TABLE IF NOT EXISTS recipe_tags (
            recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
            tag_id    INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
            PRIMARY KEY (recipe_id, tag_id)
        );

        CREATE TABLE IF NOT EXISTS pending_recipes (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            filename    TEXT NOT NULL,
            raw_text    TEXT NOT NULL,
            uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    """)
    # Migration: add columns to existing DBs that predate this version
    for col, definition in [('cuisine', 'TEXT'), ('notes', 'TEXT')]:
        try:
            db.execute(f"ALTER TABLE recipes ADD COLUMN {col} {definition}")
        except Exception:
            pass
    for col, definition in [('section', "TEXT DEFAULT ''")]:
        try:
            db.execute(f"ALTER TABLE ingredients ADD COLUMN {col} {definition}")
            db.execute(f"ALTER TABLE steps ADD COLUMN {col} {definition}")
        except Exception:
            pass
    db.commit()
    os.makedirs(UPLOAD_FOLDER, exist_ok=True)

def seed_db():
    db = get_db()
    count = db.execute("SELECT COUNT(*) FROM recipes").fetchone()[0]
    if count > 0:
        return

    seeds = [
        {
            "title": "Classic Buttermilk Pancakes",
            "description": "Fluffy, golden-brown pancakes that melt in your mouth. Perfect for lazy weekend mornings.",
            "category": "Breakfast", "cuisine": "American",
            "servings": 4, "prep_time": 10, "cook_time": 20,
            "notes": "Tip: Don't overmix the batter — lumps are fine and make the pancakes fluffier.",
            "tags": ["Quick", "Kid-Friendly", "Vegetarian"],
            "ingredients": [
                {"name": "all-purpose flour", "quantity": 2, "unit": "cups"},
                {"name": "buttermilk", "quantity": 2, "unit": "cups"},
                {"name": "eggs", "quantity": 2, "unit": ""},
                {"name": "butter, melted", "quantity": 4, "unit": "tbsp"},
                {"name": "sugar", "quantity": 2, "unit": "tbsp"},
                {"name": "baking powder", "quantity": 2, "unit": "tsp"},
                {"name": "baking soda", "quantity": 0.5, "unit": "tsp"},
                {"name": "salt", "quantity": 0.5, "unit": "tsp"},
                {"name": "vanilla extract", "quantity": 1, "unit": "tsp"},
            ],
            "steps": [
                "Whisk together the flour, sugar, baking powder, baking soda, and salt in a large bowl.",
                "In a separate bowl, beat the eggs, then mix in buttermilk, melted butter, and vanilla extract.",
                "Pour the wet ingredients into the dry ingredients and stir until just combined. A few lumps are fine.",
                "Heat a non-stick skillet over medium heat (375°F / 190°C). Lightly grease with butter.",
                "Pour about ¼ cup of batter per pancake. Cook until bubbles form on the surface, about 2–3 minutes.",
                "Flip and cook another 1–2 minutes until golden brown. Serve with maple syrup.",
            ]
        },
        {
            "title": "Chocolate Lava Cake",
            "description": "Decadent individual chocolate cakes with a warm, molten center.",
            "category": "Dessert", "cuisine": "French",
            "servings": 4, "prep_time": 15, "cook_time": 12,
            "notes": "Can be refrigerated unbaked for up to 24 hours. Add 1–2 minutes to bake time if cooking from cold.",
            "tags": ["Indulgent", "Make-Ahead", "Vegetarian"],
            "ingredients": [
                {"name": "dark chocolate (70%)", "quantity": 6, "unit": "oz"},
                {"name": "unsalted butter", "quantity": 6, "unit": "tbsp"},
                {"name": "powdered sugar", "quantity": 1.5, "unit": "cups"},
                {"name": "eggs", "quantity": 2, "unit": ""},
                {"name": "egg yolks", "quantity": 2, "unit": ""},
                {"name": "all-purpose flour", "quantity": 6, "unit": "tbsp"},
                {"name": "cocoa powder", "quantity": 2, "unit": "tbsp"},
                {"name": "vanilla extract", "quantity": 1, "unit": "tsp"},
                {"name": "salt", "quantity": 0.25, "unit": "tsp"},
            ],
            "steps": [
                "Preheat oven to 425°F (220°C). Grease 4 ramekins with butter and dust with cocoa powder.",
                "Melt chocolate and butter together in a double boiler or microwave in 30-second bursts, stirring until smooth.",
                "Whisk in powdered sugar until combined. Add eggs and egg yolks one at a time.",
                "Stir in vanilla and salt. Fold in flour until just incorporated.",
                "Divide batter among ramekins. Bake 12–13 minutes until edges are set but center still jiggles.",
                "Let stand 1 minute, then invert onto plates. Serve immediately.",
            ]
        },
        {
            "title": "Thai Green Curry with Tofu",
            "description": "A vibrant, aromatic vegan curry with creamy coconut milk and fresh herbs.",
            "category": "Dinner", "cuisine": "Thai",
            "servings": 4, "prep_time": 20, "cook_time": 25,
            "notes": "For more heat, add extra curry paste or a sliced fresh chili. Leftovers keep well for 3 days refrigerated.",
            "tags": ["Vegan", "Spicy", "Gluten-Free"],
            "ingredients": [
                {"name": "firm tofu", "quantity": 14, "unit": "oz"},
                {"name": "coconut milk", "quantity": 2, "unit": "cups"},
                {"name": "vegetable broth", "quantity": 1, "unit": "cup"},
                {"name": "green curry paste", "quantity": 3, "unit": "tbsp"},
                {"name": "zucchini, sliced", "quantity": 2, "unit": ""},
                {"name": "red bell pepper, sliced", "quantity": 1, "unit": ""},
                {"name": "baby spinach", "quantity": 4, "unit": "cups"},
                {"name": "coconut oil", "quantity": 2, "unit": "tbsp"},
                {"name": "soy sauce", "quantity": 2, "unit": "tbsp"},
                {"name": "lime juice", "quantity": 2, "unit": "tbsp"},
                {"name": "brown sugar", "quantity": 1, "unit": "tsp"},
                {"name": "fresh basil leaves", "quantity": 0.5, "unit": "cups"},
                {"name": "jasmine rice (cooked)", "quantity": 2, "unit": "cups"},
            ],
            "steps": [
                "Press tofu between paper towels for 10 minutes. Cut into 1-inch cubes.",
                "Heat 1 tbsp coconut oil in a wok over high heat. Fry tofu until golden, about 5–6 minutes. Set aside.",
                "Heat remaining oil. Add curry paste and cook 1–2 minutes until fragrant.",
                "Pour in coconut milk and broth. Bring to a simmer.",
                "Add zucchini and bell pepper. Simmer 5–7 minutes until tender-crisp.",
                "Stir in soy sauce, lime juice, and sugar. Taste and adjust seasoning.",
                "Add tofu and spinach; stir until wilted, about 1 minute.",
                "Remove from heat, stir in basil. Serve over jasmine rice.",
            ]
        },
    ]

    for recipe in seeds:
        cur = db.execute(
            """INSERT INTO recipes (title, description, category, cuisine, servings,
               prep_time, cook_time, image_url, notes)
               VALUES (?,?,?,?,?,?,?,?,?)""",
            (recipe["title"], recipe["description"], recipe["category"],
             recipe.get("cuisine", ""), recipe["servings"], recipe["prep_time"],
             recipe["cook_time"], "", recipe.get("notes", ""))
        )
        rid = cur.lastrowid
        for i, ing in enumerate(recipe["ingredients"]):
            db.execute(
                "INSERT INTO ingredients (recipe_id, name, quantity, unit, sort_order) VALUES (?,?,?,?,?)",
                (rid, ing["name"], ing["quantity"], ing["unit"], i)
            )
        for i, step in enumerate(recipe["steps"]):
            db.execute(
                "INSERT INTO steps (recipe_id, step_number, instruction) VALUES (?,?,?)",
                (rid, i + 1, step)
            )
        for tag_name in recipe.get("tags", []):
            _upsert_tag(db, rid, tag_name)
    db.commit()

# ── Helpers ───────────────────────────────────────────────────────────────────

def recipe_row_to_dict(row):
    return {k: row[k] for k in row.keys()}

def _upsert_tag(db, recipe_id, tag_name):
    tag_name = tag_name.strip()
    if not tag_name:
        return
    row = db.execute("SELECT id FROM tags WHERE name=?", (tag_name,)).fetchone()
    tag_id = row['id'] if row else db.execute("INSERT INTO tags (name) VALUES (?)", (tag_name,)).lastrowid
    db.execute("INSERT OR IGNORE INTO recipe_tags (recipe_id, tag_id) VALUES (?,?)", (recipe_id, tag_id))

def _upsert_children(db, rid, body):
    for i, ing in enumerate(body.get('ingredients', [])):
        db.execute(
            "INSERT INTO ingredients (recipe_id, name, quantity, unit, section, sort_order) VALUES (?,?,?,?,?,?)",
            (rid, ing.get('name', ''), ing.get('quantity'), ing.get('unit', ''), ing.get('section', ''), i)
        )
    for i, step in enumerate(body.get('steps', [])):
        if isinstance(step, str):
            instruction, section = step, ''
        else:
            instruction = step.get('instruction', '')
            section = step.get('section', '')
        db.execute("INSERT INTO steps (recipe_id, step_number, section, instruction) VALUES (?,?,?,?)",
                   (rid, i + 1, section, instruction))
    db.execute("DELETE FROM recipe_tags WHERE recipe_id=?", (rid,))
    for tag_name in body.get('tags', []):
        _upsert_tag(db, rid, tag_name)

def get_recipe_tags(db, recipe_id):
    rows = db.execute("""
        SELECT t.name FROM tags t
        JOIN recipe_tags rt ON rt.tag_id = t.id
        WHERE rt.recipe_id = ? ORDER BY t.name
    """, (recipe_id,)).fetchall()
    return [r['name'] for r in rows]

# ── Frontend ──────────────────────────────────────────────────────────────────

@app.route('/')
def index():
    return render_template('index.html')

# ── Tags API ──────────────────────────────────────────────────────────────────

@app.route('/api/tags', methods=['GET'])
def list_tags():
    db = get_db()
    rows = db.execute("""
        SELECT t.name, COUNT(rt.recipe_id) as count FROM tags t
        LEFT JOIN recipe_tags rt ON rt.tag_id = t.id
        GROUP BY t.id ORDER BY count DESC, t.name
    """).fetchall()
    return jsonify([{'name': r['name'], 'count': r['count']} for r in rows])

# ── Cuisines API ──────────────────────────────────────────────────────────────

@app.route('/api/cuisines', methods=['GET'])
def list_cuisines():
    db = get_db()
    rows = db.execute("""
        SELECT cuisine, COUNT(*) as count FROM recipes
        WHERE cuisine IS NOT NULL AND cuisine != ''
        GROUP BY cuisine ORDER BY count DESC, cuisine
    """).fetchall()
    return jsonify([{'name': r['cuisine'], 'count': r['count']} for r in rows])

# ── Recipes API ───────────────────────────────────────────────────────────────

@app.route('/api/recipes', methods=['GET'])
def list_recipes():
    db = get_db()
    q = request.args.get('q', '').strip()
    tags_filter = request.args.getlist('tag')
    category_filter = request.args.get('category', '').strip()
    cuisine_filter = request.args.get('cuisine', '').strip()

    sql = """
        SELECT DISTINCT r.* FROM recipes r
        LEFT JOIN ingredients i ON i.recipe_id = r.id
        LEFT JOIN recipe_tags rt ON rt.recipe_id = r.id
        LEFT JOIN tags t ON t.id = rt.tag_id
        WHERE 1=1
    """
    params = []

    if q:
        sql += " AND (r.title LIKE ? OR r.description LIKE ? OR i.name LIKE ?)"
        pattern = f'%{q}%'
        params += [pattern, pattern, pattern]
    if category_filter:
        sql += " AND LOWER(r.category) = LOWER(?)"
        params.append(category_filter)
    if cuisine_filter:
        sql += " AND LOWER(r.cuisine) = LOWER(?)"
        params.append(cuisine_filter)
    if tags_filter:
        placeholders = ','.join('?' * len(tags_filter))
        sql += f"""
            AND r.id IN (
                SELECT rt2.recipe_id FROM recipe_tags rt2
                JOIN tags t2 ON t2.id = rt2.tag_id
                WHERE t2.name IN ({placeholders})
                GROUP BY rt2.recipe_id HAVING COUNT(DISTINCT t2.name) = {len(tags_filter)}
            )
        """
        params += tags_filter

    sql += " ORDER BY r.created_at DESC"
    rows = db.execute(sql, params).fetchall()
    result = []
    for r in rows:
        d = recipe_row_to_dict(r)
        d['tags'] = get_recipe_tags(db, r['id'])
        result.append(d)
    return jsonify(result)

@app.route('/api/recipes/<int:rid>', methods=['GET'])
def get_recipe(rid):
    db = get_db()
    recipe = db.execute("SELECT * FROM recipes WHERE id=?", (rid,)).fetchone()
    if not recipe:
        return jsonify({'error': 'Not found'}), 404
    ingredients = db.execute("SELECT * FROM ingredients WHERE recipe_id=? ORDER BY sort_order", (rid,)).fetchall()
    steps = db.execute("SELECT * FROM steps WHERE recipe_id=? ORDER BY step_number", (rid,)).fetchall()
    data = recipe_row_to_dict(recipe)
    data['ingredients'] = [recipe_row_to_dict(i) for i in ingredients]
    data['steps'] = [recipe_row_to_dict(s) for s in steps]
    data['tags'] = get_recipe_tags(db, rid)
    return jsonify(data)

@app.route('/api/recipes', methods=['POST'])
def create_recipe():
    db = get_db()
    body = request.get_json(force=True)
    if not body.get('title'):
        return jsonify({'error': 'Title is required'}), 400
    cur = db.execute(
        """INSERT INTO recipes (title, description, category, cuisine, servings,
           prep_time, cook_time, image_url, notes) VALUES (?,?,?,?,?,?,?,?,?)""",
        (body['title'], body.get('description'), body.get('category'),
         body.get('cuisine', ''), body.get('servings', 4),
         body.get('prep_time'), body.get('cook_time'),
         body.get('image_url', ''), body.get('notes', ''))
    )
    rid = cur.lastrowid
    _upsert_children(db, rid, body)
    db.commit()
    return get_recipe(rid)

@app.route('/api/recipes/<int:rid>', methods=['PUT'])
def update_recipe(rid):
    db = get_db()
    if not db.execute("SELECT id FROM recipes WHERE id=?", (rid,)).fetchone():
        return jsonify({'error': 'Not found'}), 404
    body = request.get_json(force=True)
    db.execute(
        """UPDATE recipes SET title=?, description=?, category=?, cuisine=?, servings=?,
           prep_time=?, cook_time=?, image_url=?, notes=?, updated_at=CURRENT_TIMESTAMP
           WHERE id=?""",
        (body['title'], body.get('description'), body.get('category'),
         body.get('cuisine', ''), body.get('servings', 4),
         body.get('prep_time'), body.get('cook_time'),
         body.get('image_url', ''), body.get('notes', ''), rid)
    )
    db.execute("DELETE FROM ingredients WHERE recipe_id=?", (rid,))
    db.execute("DELETE FROM steps WHERE recipe_id=?", (rid,))
    _upsert_children(db, rid, body)
    db.commit()
    return get_recipe(rid)

@app.route('/api/recipes/<int:rid>', methods=['DELETE'])
def delete_recipe(rid):
    db = get_db()
    if not db.execute("SELECT id FROM recipes WHERE id=?", (rid,)).fetchone():
        return jsonify({'error': 'Not found'}), 404
    db.execute("DELETE FROM recipes WHERE id=?", (rid,))
    db.commit()
    return jsonify({'ok': True})

# ── Upload / Pending ──────────────────────────────────────────────────────────

@app.route('/api/upload', methods=['POST'])
def upload_txt():
    if 'file' not in request.files:
        return jsonify({'error': 'No file provided'}), 400
    file = request.files['file']
    if not file.filename or not file.filename.lower().endswith('.txt'):
        return jsonify({'error': 'Only .txt files are supported'}), 400
    raw_text = file.read().decode('utf-8', errors='replace')
    if not raw_text.strip():
        return jsonify({'error': 'File is empty'}), 400
    db = get_db()
    cur = db.execute("INSERT INTO pending_recipes (filename, raw_text) VALUES (?,?)", (file.filename, raw_text))
    db.commit()
    return jsonify({'id': cur.lastrowid, 'filename': file.filename, 'raw_text': raw_text})

@app.route('/api/pending', methods=['GET'])
def list_pending():
    db = get_db()
    rows = db.execute("SELECT id, filename, uploaded_at FROM pending_recipes ORDER BY uploaded_at DESC").fetchall()
    return jsonify([recipe_row_to_dict(r) for r in rows])

@app.route('/api/pending/<int:pid>', methods=['GET'])
def get_pending(pid):
    db = get_db()
    row = db.execute("SELECT * FROM pending_recipes WHERE id=?", (pid,)).fetchone()
    if not row:
        return jsonify({'error': 'Not found'}), 404
    return jsonify(recipe_row_to_dict(row))

@app.route('/api/pending/<int:pid>', methods=['DELETE'])
def delete_pending(pid):
    db = get_db()
    if not db.execute("SELECT id FROM pending_recipes WHERE id=?", (pid,)).fetchone():
        return jsonify({'error': 'Not found'}), 404
    db.execute("DELETE FROM pending_recipes WHERE id=?", (pid,))
    db.commit()
    return jsonify({'ok': True})

# ── Bootstrap ─────────────────────────────────────────────────────────────────

with app.app_context():
    init_db()
    seed_db()

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=9005, debug=False)
