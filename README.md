# Blockforge Studio — Minecraft Mod Maker & Web MCP Server

Blockforge Studio is a pure Node.js (CommonJS) and vanilla HTML/CSS/JavaScript Minecraft Mod Maker with a built-in **71-tool Web MCP server**, **no authentication required**, a layered pixel-art editor (16×16 up to 2048×2048+), a Three.js 3D model studio, version-aware Bedrock & Java validation, and individual file-by-file delivery plus ZIP / `.mcpack` / `.mcaddon` export.

## Stack & Requirements

- **Backend**: Node.js (CommonJS: `require` / `module.exports`), Express, MongoDB driver (`mongodb`), `jszip`, `pngjs`, `dotenv`
- **Frontend**: Pure HTML, CSS, and vanilla JavaScript (served from `public/`, Three.js served locally from `node_modules/three/`)
- **No build step required**: Start directly with `node index.js`
- **Authentication**: None (direct workspace access)

## Environment Configuration

Exactly **one** environment variable is used for the database (`.env.example` contains only `DB=`):

```env
DB=mongodb+srv://<user>:<password>@<cluster>/<dbname>?retryWrites=true&w=majority
```

- The database name is automatically extracted from the URI path (defaulting to `blockforge_studio`).
- No separate username, password, or database name environment variables are required.
- When `DB` is unset during local preview, the server automatically falls back to a local JSON store under `./data/local-store.json` and surfaces a clear notice in the UI.
- `PORT` is read automatically from `process.env.PORT` (defaults to `3000`) and binds to `0.0.0.0` for Render and container hosts.

## Local Setup & Running

```bash
npm install
npm start
```

Open `http://localhost:3000` in your browser.

## Running Tests & Syntax Checks

```bash
npm run lint
npm test
```

## Deploying to Render (or similar Node.js hosts)

1. Push the repository to GitHub/GitLab.
2. Create a new **Web Service** on Render:
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
3. Add the environment variable:
   - `DB` = your MongoDB Atlas or hosted MongoDB connection string.

## Connecting an AI Client via Web MCP

The MCP server implements JSON-RPC 2.0 over HTTP (`POST /mcp`) plus an SSE discovery endpoint (`GET /mcp/sse`) and a REST catalog (`GET /api/mcp/tools`).

Example MCP client config:

```json
{
  "mcpServers": {
    "blockforge-studio": {
      "url": "https://your-host.example.com/mcp",
      "transport": "http"
    }
  }
}
```

### Tool Categories (71 Focused Tools)

- **Project tools (11)**: `create_project`, `delete_project`, `duplicate_project`, `list_projects`, `inspect_project`, `update_project`, `configure_project`, `import_project`, `export_project`, `get_project_tree`, `restore_project_version`
- **File & folder tools (14)**: `create_file`, `read_file`, `update_file`, `delete_file`, `rename_file`, `copy_file`, `move_file`, `search_files`, `list_files`, `create_folder`, `delete_folder`, `read_multiple_files`, `batch_file_operations`, `get_file_metadata`
- **Minecraft content tools (15)**: `create_block`, `create_item`, `create_entity`, `create_weapon`, `create_armor`, `create_recipe`, `create_loot_table`, `create_function`, `create_particle`, `create_animation`, `create_sound_definition`, `create_structure`, `create_behavior`, `create_resource_pack`, `create_behavior_pack`
- **Validation & build tools (8 unique + `export_project`)**: `validate_project`, `validate_json`, `validate_manifest`, `check_compatibility`, `inspect_errors`, `fix_validation_error`, `build_project`, `get_build_status`
- **AI drawing tools (23)**: `create_canvas`, `resize_canvas`, `draw_pixel`, `draw_line`, `draw_rectangle`, `draw_circle`, `fill_area`, `erase_pixels`, `set_pixel_color`, `get_pixel`, `get_canvas_data`, `create_layer`, `delete_layer`, `merge_layers`, `set_layer_visibility`, `set_layer_opacity`, `undo_drawing`, `redo_drawing`, `import_image`, `export_png`, `generate_texture`, `generate_palette`, `preview_texture`

## Individual File-by-File Delivery

Every file inside a project is listed separately in **Files & Code** with its exact relative path, filename, extension, file type, size, version, preview/code view, and individual **Download**, **Rename/Move**, **Edit**, and **Delete** actions. ZIP, `.mcaddon`, and `.mcpack` exports are provided as optional extras.
