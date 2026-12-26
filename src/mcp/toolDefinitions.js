'use strict';

const projectIdProp = { type: 'string', description: 'Target project UUID.' };
const pathProp = { type: 'string', description: 'Relative path inside the project (no leading slash or "..").' };

const TOOL_DEFINITIONS = [
  // 1. Project tools (11)
  {
    name: 'create_project',
    category: 'project',
    description: 'Create a new Minecraft Bedrock or Java project with version-aware pack scaffolding.',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', description: 'Project display name.' },
        description: { type: 'string' },
        edition: { type: 'string', enum: ['bedrock', 'java'], default: 'bedrock' },
        version: { type: 'string', description: 'Minecraft version (e.g. 1.21.50 or 1.21.4).' },
        pack_type: { type: 'string', enum: ['addon', 'resource_pack', 'behavior_pack'], default: 'addon' },
        namespace: { type: 'string' },
        scaffold: { type: 'boolean', default: true }
      }
    }
  },
  {
    name: 'delete_project',
    category: 'project',
    description: 'Delete a project and all its files, textures, models, backups, and version history.',
    inputSchema: { type: 'object', required: ['project_id'], properties: { project_id: projectIdProp } }
  },
  {
    name: 'duplicate_project',
    category: 'project',
    description: 'Create a full copy of an existing project including files, textures, and models.',
    inputSchema: { type: 'object', required: ['project_id'], properties: { project_id: projectIdProp, name: { type: 'string' } } }
  },
  {
    name: 'list_projects',
    category: 'project',
    description: 'List projects owned by the authenticated user with optional edition or search filters.',
    inputSchema: {
      type: 'object',
      properties: {
        edition: { type: 'string', enum: ['bedrock', 'java'] },
        search: { type: 'string' }
      }
    }
  },
  {
    name: 'inspect_project',
    category: 'project',
    description: 'Inspect project configuration, file counts, textures, models, versions, and recent exports.',
    inputSchema: { type: 'object', required: ['project_id'], properties: { project_id: projectIdProp } }
  },
  {
    name: 'update_project',
    category: 'project',
    description: 'Update project name, description, edition, version, pack_type, or namespace.',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: projectIdProp,
        name: { type: 'string' },
        description: { type: 'string' },
        edition: { type: 'string', enum: ['bedrock', 'java'] },
        version: { type: 'string' },
        pack_type: { type: 'string', enum: ['addon', 'resource_pack', 'behavior_pack'] },
        namespace: { type: 'string' }
      }
    }
  },
  {
    name: 'configure_project',
    category: 'project',
    description: 'Update project configuration flags such as autoBackup, experimental, author, or license.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'config'],
      properties: {
        project_id: projectIdProp,
        config: { type: 'object' }
      }
    }
  },
  {
    name: 'import_project',
    category: 'project',
    description: 'Import a new project from an array of relative file entries.',
    inputSchema: {
      type: 'object',
      required: ['name', 'files'],
      properties: {
        name: { type: 'string' },
        description: { type: 'string' },
        edition: { type: 'string', enum: ['bedrock', 'java'], default: 'bedrock' },
        version: { type: 'string' },
        namespace: { type: 'string' },
        files: {
          type: 'array',
          items: {
            type: 'object',
            required: ['path', 'content'],
            properties: {
              path: pathProp,
              content: { type: 'string' },
              encoding: { type: 'string', enum: ['utf8', 'base64'] }
            }
          }
        }
      }
    }
  },
  {
    name: 'export_project',
    category: 'project',
    description: 'Package the project into a downloadable ZIP, .mcaddon, or .mcpack archive and record export history.',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: projectIdProp,
        format: { type: 'string', enum: ['zip', 'mcaddon', 'mcpack'], default: 'zip' }
      }
    }
  },
  {
    name: 'get_project_tree',
    category: 'project',
    description: 'Return the hierarchical folder and file tree for a project.',
    inputSchema: { type: 'object', required: ['project_id'], properties: { project_id: projectIdProp } }
  },
  {
    name: 'restore_project_version',
    category: 'project',
    description: 'Restore a project to a previously saved version snapshot (backs up current state first).',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'version'],
      properties: {
        project_id: projectIdProp,
        version: { type: 'integer', minimum: 1 }
      }
    }
  },

  // 2. File and folder tools (14)
  {
    name: 'create_file',
    category: 'file',
    description: 'Create a new file inside the project at a sanitized relative path.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'path'],
      properties: {
        project_id: projectIdProp,
        path: pathProp,
        content: { type: 'string', default: '' },
        encoding: { type: 'string', enum: ['utf8', 'base64'] },
        overwrite: { type: 'boolean', default: false }
      }
    }
  },
  {
    name: 'read_file',
    category: 'file',
    description: 'Read a single file along with its metadata and current version.',
    inputSchema: { type: 'object', required: ['project_id', 'path'], properties: { project_id: projectIdProp, path: pathProp } }
  },
  {
    name: 'update_file',
    category: 'file',
    description: 'Update an existing file with automatic backup of the previous version.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'path', 'content'],
      properties: {
        project_id: projectIdProp,
        path: pathProp,
        content: { type: 'string' },
        encoding: { type: 'string', enum: ['utf8', 'base64'] }
      }
    }
  },
  {
    name: 'delete_file',
    category: 'file',
    description: 'Delete a file after saving a recoverable backup.',
    inputSchema: { type: 'object', required: ['project_id', 'path'], properties: { project_id: projectIdProp, path: pathProp } }
  },
  {
    name: 'rename_file',
    category: 'file',
    description: 'Rename a file or folder within the project.',
    inputSchema: { type: 'object', required: ['project_id', 'path', 'new_path'], properties: { project_id: projectIdProp, path: pathProp, new_path: pathProp } }
  },
  {
    name: 'copy_file',
    category: 'file',
    description: 'Duplicate a file to another path in the same project.',
    inputSchema: { type: 'object', required: ['project_id', 'path', 'destination'], properties: { project_id: projectIdProp, path: pathProp, destination: pathProp } }
  },
  {
    name: 'move_file',
    category: 'file',
    description: 'Move a file to a new folder or path inside the project.',
    inputSchema: { type: 'object', required: ['project_id', 'path', 'destination'], properties: { project_id: projectIdProp, path: pathProp, destination: pathProp } }
  },
  {
    name: 'search_files',
    category: 'file',
    description: 'Search project file paths and text file contents.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'query'],
      properties: {
        project_id: projectIdProp,
        query: { type: 'string' },
        case_sensitive: { type: 'boolean', default: false }
      }
    }
  },
  {
    name: 'list_files',
    category: 'file',
    description: 'List individual files and metadata in a project or subfolder.',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: projectIdProp,
        folder: { type: 'string', default: '' },
        include_folders: { type: 'boolean', default: true }
      }
    }
  },
  {
    name: 'create_folder',
    category: 'file',
    description: 'Create an explicit folder entry inside the project.',
    inputSchema: { type: 'object', required: ['project_id', 'path'], properties: { project_id: projectIdProp, path: pathProp } }
  },
  {
    name: 'delete_folder',
    category: 'file',
    description: 'Delete a folder and its contained entries (backing up files first).',
    inputSchema: { type: 'object', required: ['project_id', 'path'], properties: { project_id: projectIdProp, path: pathProp } }
  },
  {
    name: 'read_multiple_files',
    category: 'file',
    description: 'Read multiple project files in one call with per-file success/error reporting.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'paths'],
      properties: {
        project_id: projectIdProp,
        paths: { type: 'array', items: { type: 'string' } }
      }
    }
  },
  {
    name: 'batch_file_operations',
    category: 'file',
    description: 'Execute multiple file operations (create, update, upsert, delete, rename, move, copy, create_folder) with per-file reporting.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'operations'],
      properties: {
        project_id: projectIdProp,
        operations: { type: 'array', items: { type: 'object' } }
      }
    }
  },
  {
    name: 'get_file_metadata',
    category: 'file',
    description: 'Get size, type, MIME type, version, timestamps, and backup history for a file.',
    inputSchema: { type: 'object', required: ['project_id', 'path'], properties: { project_id: projectIdProp, path: pathProp } }
  },

  // 3. Minecraft content tools (15)
  ...[
    ['create_block', 'Generate a custom block JSON definition matching the project edition and version.'],
    ['create_item', 'Generate a custom item definition matching the project edition and version.'],
    ['create_entity', 'Generate a custom entity/mob definition (Bedrock Edition native).'],
    ['create_weapon', 'Generate a custom weapon definition with damage and durability components.'],
    ['create_armor', 'Generate a custom armor piece definition with slot and protection values.'],
    ['create_recipe', 'Generate a shaped, shapeless, or smelting recipe JSON file.'],
    ['create_loot_table', 'Generate a loot table JSON file for blocks or entities.'],
    ['create_function', 'Generate a .mcfunction command script file.'],
    ['create_particle', 'Generate a custom particle emitter JSON (Bedrock Edition).'],
    ['create_animation', 'Generate a Bedrock entity animation JSON file.'],
    ['create_sound_definition', 'Register a custom sound definition in sound_definitions.json or sounds.json.'],
    ['create_structure', 'Generate a structure descriptor JSON template.'],
    ['create_behavior', 'Generate a Bedrock component_groups and events behavior override file.'],
    ['create_resource_pack', 'Scaffold or update the project resource pack manifest and base assets.'],
    ['create_behavior_pack', 'Scaffold or update the project behavior pack (or Java data pack).']
  ].map(([name, description]) => ({
    name,
    category: 'minecraft',
    description,
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: projectIdProp,
        id: { type: 'string', description: 'Identifier slug (e.g. ruby_ore).' },
        name: { type: 'string', description: 'Display name.' },
        namespace: { type: 'string' },
        category: { type: 'string' },
        hardness: { type: 'number' },
        resistance: { type: 'number' },
        light_emission: { type: 'number' },
        damage: { type: 'number' },
        durability: { type: 'number' },
        protection: { type: 'number' },
        slot: { type: 'string' },
        health: { type: 'number' },
        speed: { type: 'number' },
        recipe_type: { type: 'string', enum: ['shaped', 'shapeless', 'smelting'] },
        pattern: { type: 'array' },
        key: { type: 'object' },
        ingredients: { type: 'array' },
        input: { type: 'string' },
        output: { type: 'string' },
        count: { type: 'number' },
        drop_item: { type: 'string' },
        commands: { type: 'string' },
        overwrite: { type: 'boolean', default: true }
      }
    }
  })),

  // 4. Validation and build tools (8 unique; export_project shared above)
  {
    name: 'validate_project',
    category: 'validation',
    description: 'Validate every JSON file, manifest/pack.mcmeta, UUID uniqueness, and edition alignment in the project.',
    inputSchema: { type: 'object', required: ['project_id'], properties: { project_id: projectIdProp } }
  },
  {
    name: 'validate_json',
    category: 'validation',
    description: 'Validate raw JSON content or a project JSON file.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: projectIdProp,
        path: pathProp,
        content: { type: 'string' }
      }
    }
  },
  {
    name: 'validate_manifest',
    category: 'validation',
    description: 'Validate a Bedrock manifest.json or Java pack.mcmeta file or string.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: projectIdProp,
        edition: { type: 'string', enum: ['bedrock', 'java'] },
        path: pathProp,
        content: { type: 'string' }
      }
    }
  },
  {
    name: 'check_compatibility',
    category: 'validation',
    description: 'Check Minecraft feature compatibility for a given edition and version.',
    inputSchema: {
      type: 'object',
      required: ['edition', 'version'],
      properties: {
        edition: { type: 'string', enum: ['bedrock', 'java'] },
        version: { type: 'string' },
        features: { type: 'array', items: { type: 'string' } }
      }
    }
  },
  {
    name: 'inspect_errors',
    category: 'validation',
    description: 'Inspect current validation errors and warnings for a project.',
    inputSchema: { type: 'object', required: ['project_id'], properties: { project_id: projectIdProp } }
  },
  {
    name: 'fix_validation_error',
    category: 'validation',
    description: 'Automatically fix supported validation errors such as trailing commas, missing UUIDs, or invalid manifest fields.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'file_path', 'error_code'],
      properties: {
        project_id: projectIdProp,
        file_path: pathProp,
        error_code: { type: 'string' }
      }
    }
  },
  {
    name: 'build_project',
    category: 'validation',
    description: 'Run full validation and build verification for the project, persisting a build job record.',
    inputSchema: { type: 'object', required: ['project_id'], properties: { project_id: projectIdProp } }
  },
  {
    name: 'get_build_status',
    category: 'validation',
    description: 'Retrieve the latest build job status (or a specific build_id) for a project.',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: projectIdProp,
        build_id: { type: 'string' }
      }
    }
  },

  // 5. AI drawing MCP tools (23)
  {
    name: 'create_canvas',
    category: 'drawing',
    description: 'Create a layered pixel-art canvas (presets 16..2048 or custom safe dimensions).',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: projectIdProp,
        name: { type: 'string' },
        width: { type: 'integer', minimum: 1, maximum: 2048, default: 16 },
        height: { type: 'integer', minimum: 1, maximum: 2048, default: 16 },
        path: { type: 'string' }
      }
    }
  },
  {
    name: 'resize_canvas',
    category: 'drawing',
    description: 'Resize or crop a pixel-art canvas using nearest-neighbor crisp pixel scaling.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'canvas_id', 'width', 'height'],
      properties: {
        project_id: projectIdProp,
        canvas_id: { type: 'string' },
        width: { type: 'integer', minimum: 1, maximum: 2048 },
        height: { type: 'integer', minimum: 1, maximum: 2048 },
        crop: { type: 'boolean', default: false }
      }
    }
  },
  {
    name: 'draw_pixel',
    category: 'drawing',
    description: 'Draw a single pixel or a batch array of pixels onto a canvas layer.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'canvas_id'],
      properties: {
        project_id: projectIdProp,
        canvas_id: { type: 'string' },
        layer_id: { type: 'string' },
        x: { type: 'integer' },
        y: { type: 'integer' },
        color: { type: 'string', default: '#4ade80' },
        pixels: { type: 'array', description: 'Optional batch [{x, y, color}] for efficient region edits.' }
      }
    }
  },
  {
    name: 'draw_line',
    category: 'drawing',
    description: 'Draw a crisp pixel line between two coordinates using Bresenham rasterization.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'canvas_id', 'x0', 'y0', 'x1', 'y1'],
      properties: {
        project_id: projectIdProp, canvas_id: { type: 'string' }, layer_id: { type: 'string' },
        x0: { type: 'integer' }, y0: { type: 'integer' }, x1: { type: 'integer' }, y1: { type: 'integer' },
        color: { type: 'string', default: '#ffffff' }
      }
    }
  },
  {
    name: 'draw_rectangle',
    category: 'drawing',
    description: 'Draw an outlined or filled pixel rectangle.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'canvas_id', 'x', 'y', 'width', 'height'],
      properties: {
        project_id: projectIdProp, canvas_id: { type: 'string' }, layer_id: { type: 'string' },
        x: { type: 'integer' }, y: { type: 'integer' }, width: { type: 'integer' }, height: { type: 'integer' },
        color: { type: 'string', default: '#ffffff' }, filled: { type: 'boolean', default: false }
      }
    }
  },
  {
    name: 'draw_circle',
    category: 'drawing',
    description: 'Draw an outlined or filled pixel circle.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'canvas_id', 'cx', 'cy', 'radius'],
      properties: {
        project_id: projectIdProp, canvas_id: { type: 'string' }, layer_id: { type: 'string' },
        cx: { type: 'integer' }, cy: { type: 'integer' }, radius: { type: 'integer' },
        color: { type: 'string', default: '#ffffff' }, filled: { type: 'boolean', default: false }
      }
    }
  },
  {
    name: 'fill_area',
    category: 'drawing',
    description: 'Flood-fill a contiguous region matching the starting pixel color.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'canvas_id', 'x', 'y', 'color'],
      properties: {
        project_id: projectIdProp, canvas_id: { type: 'string' }, layer_id: { type: 'string' },
        x: { type: 'integer' }, y: { type: 'integer' }, color: { type: 'string' }
      }
    }
  },
  {
    name: 'erase_pixels',
    category: 'drawing',
    description: 'Erase a single pixel, a rectangular region, or a batch of pixel coordinates to transparent.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'canvas_id'],
      properties: {
        project_id: projectIdProp, canvas_id: { type: 'string' }, layer_id: { type: 'string' },
        x: { type: 'integer' }, y: { type: 'integer' }, width: { type: 'integer' }, height: { type: 'integer' },
        pixels: { type: 'array' }
      }
    }
  },
  {
    name: 'set_pixel_color',
    category: 'drawing',
    description: 'Set the RGBA hex color of a specific pixel on the active or specified layer.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'canvas_id', 'x', 'y', 'color'],
      properties: {
        project_id: projectIdProp, canvas_id: { type: 'string' }, layer_id: { type: 'string' },
        x: { type: 'integer' }, y: { type: 'integer' }, color: { type: 'string' }
      }
    }
  },
  {
    name: 'get_pixel',
    category: 'drawing',
    description: 'Inspect the RGBA and hex color value at a coordinate.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'canvas_id', 'x', 'y'],
      properties: {
        project_id: projectIdProp, canvas_id: { type: 'string' }, layer_id: { type: 'string' },
        x: { type: 'integer' }, y: { type: 'integer' }
      }
    }
  },
  {
    name: 'get_canvas_data',
    category: 'drawing',
    description: 'Retrieve canvas metadata, layers, composited PNG base64, and optional pixel region matrix.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'canvas_id'],
      properties: {
        project_id: projectIdProp, canvas_id: { type: 'string' },
        region: { type: 'object', properties: { x: { type: 'integer' }, y: { type: 'integer' }, width: { type: 'integer' }, height: { type: 'integer' } } }
      }
    }
  },
  {
    name: 'create_layer',
    category: 'drawing',
    description: 'Add a new transparent layer to a canvas.',
    inputSchema: { type: 'object', required: ['project_id', 'canvas_id'], properties: { project_id: projectIdProp, canvas_id: { type: 'string' }, name: { type: 'string' } } }
  },
  {
    name: 'delete_layer',
    category: 'drawing',
    description: 'Delete a layer from a canvas (at least one layer must remain).',
    inputSchema: { type: 'object', required: ['project_id', 'canvas_id', 'layer_id'], properties: { project_id: projectIdProp, canvas_id: { type: 'string' }, layer_id: { type: 'string' } } }
  },
  {
    name: 'merge_layers',
    category: 'drawing',
    description: 'Merge specified layers (or all layers) into a single composited layer.',
    inputSchema: { type: 'object', required: ['project_id', 'canvas_id'], properties: { project_id: projectIdProp, canvas_id: { type: 'string' }, layer_ids: { type: 'array', items: { type: 'string' } } } }
  },
  {
    name: 'set_layer_visibility',
    category: 'drawing',
    description: 'Show or hide a specific canvas layer.',
    inputSchema: { type: 'object', required: ['project_id', 'canvas_id', 'layer_id', 'visible'], properties: { project_id: projectIdProp, canvas_id: { type: 'string' }, layer_id: { type: 'string' }, visible: { type: 'boolean' } } }
  },
  {
    name: 'set_layer_opacity',
    category: 'drawing',
    description: 'Set layer opacity between 0.0 and 1.0.',
    inputSchema: { type: 'object', required: ['project_id', 'canvas_id', 'layer_id', 'opacity'], properties: { project_id: projectIdProp, canvas_id: { type: 'string' }, layer_id: { type: 'string' }, opacity: { type: 'number', minimum: 0, maximum: 1 } } }
  },
  {
    name: 'undo_drawing',
    category: 'drawing',
    description: 'Undo the last drawing operation on a canvas.',
    inputSchema: { type: 'object', required: ['project_id', 'canvas_id'], properties: { project_id: projectIdProp, canvas_id: { type: 'string' } } }
  },
  {
    name: 'redo_drawing',
    category: 'drawing',
    description: 'Redo a previously undone drawing operation.',
    inputSchema: { type: 'object', required: ['project_id', 'canvas_id'], properties: { project_id: projectIdProp, canvas_id: { type: 'string' } } }
  },
  {
    name: 'import_image',
    category: 'drawing',
    description: 'Import a base64 PNG image as a new canvas or as a new layer on an existing canvas.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'png_base64'],
      properties: {
        project_id: projectIdProp,
        canvas_id: { type: 'string' },
        name: { type: 'string' },
        layer_name: { type: 'string' },
        png_base64: { type: 'string' }
      }
    }
  },
  {
    name: 'export_png',
    category: 'drawing',
    description: 'Composite and export a canvas as PNG base64, optionally saving directly into the project files.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'canvas_id'],
      properties: {
        project_id: projectIdProp,
        canvas_id: { type: 'string' },
        save_to_path: { type: 'string' }
      }
    }
  },
  {
    name: 'generate_texture',
    category: 'drawing',
    description: 'Procedurally generate a real pixel-art Minecraft texture (stone, ore, bricks, wood, grass, sword).',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: projectIdProp,
        name: { type: 'string' },
        pattern: { type: 'string', enum: ['stone', 'ore', 'bricks', 'wood', 'grass', 'sword'], default: 'ore' },
        width: { type: 'integer', default: 16 },
        height: { type: 'integer', default: 16 },
        base_color: { type: 'string' },
        accent_color: { type: 'string' },
        seed: { type: 'integer' },
        save_to_path: { type: 'string' }
      }
    }
  },
  {
    name: 'generate_palette',
    category: 'drawing',
    description: 'Generate a harmonious pixel-art color ramp palette from a base hex color.',
    inputSchema: {
      type: 'object',
      properties: {
        base_color: { type: 'string', default: '#4ade80' },
        count: { type: 'integer', minimum: 3, maximum: 24, default: 8 },
        style: { type: 'string', enum: ['material', 'shading', 'warm', 'cool'], default: 'material' }
      }
    }
  },
  {
    name: 'preview_texture',
    category: 'drawing',
    description: 'Return a composited PNG data URL preview and metadata for a canvas.',
    inputSchema: { type: 'object', required: ['project_id', 'canvas_id'], properties: { project_id: projectIdProp, canvas_id: { type: 'string' } } }
  }
];

module.exports = {
  TOOL_DEFINITIONS,
  TOOL_MAP: new Map(TOOL_DEFINITIONS.map((t) => [t.name, t]))
};
