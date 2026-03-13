import { BaseDirectory, readDir, readTextFile, writeTextFile, mkdir, remove, rename, stat, exists, copyFile } from '@tauri-apps/plugin-fs';
import { join, dirname } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-shell';

export interface FileNode {
  id: string; // full path
  name: string;
  path: string;
  type: 'file' | 'folder';
  children?: FileNode[];
  mtime?: Date;
}

export interface MemoryMetadata {
  title?: string;
  tags?: string[];
  status?: 'active' | 'archived' | 'draft';
  importance?: number;
  [key: string]: any;
}

// Simple frontmatter parser
export const parseFrontmatter = (content: string): { metadata: MemoryMetadata; body: string } => {
  const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) {
    return { metadata: {}, body: content };
  }

  const yaml = match[1];
  const body = match[2];
  const metadata: MemoryMetadata = {};

  yaml.split('\n').forEach(line => {
    const [key, ...values] = line.split(':');
    if (key && values.length) {
      const value = values.join(':').trim();
      // Basic parsing for arrays and strings
      if (value.startsWith('[') && value.endsWith(']')) {
        metadata[key.trim()] = value.slice(1, -1).split(',').map(v => v.trim().replace(/^['"]|['"]$/g, ''));
      } else {
        metadata[key.trim()] = value.replace(/^['"]|['"]$/g, '');
      }
    }
  });

  return { metadata, body };
};

// Simple frontmatter serializer
export const stringifyFrontmatter = (metadata: MemoryMetadata, body: string): string => {
  if (Object.keys(metadata).length === 0) return body;

  const yamlLines = Object.entries(metadata).map(([key, value]) => {
    if (Array.isArray(value)) {
      return `${key}: [${value.map(v => `"${v}"`).join(', ')}]`;
    }
    return `${key}: ${value}`;
  });

  return `---\n${yamlLines.join('\n')}\n---\n${body}`;
};

export const ensureDirectory = async (path: string) => {
  const doesExist = await exists(path);
  if (!doesExist) {
    await mkdir(path, { recursive: true });
  }
};

export type SortOption = 'name' | 'date' | 'date-desc';

export const readDirRecursive = async (path: string, sort: SortOption = 'name'): Promise<FileNode[]> => {
  try {
    const entries = await readDir(path);
    const nodes: FileNode[] = [];

    // Process entries to get stats if needed for sorting
    for (const entry of entries) {
      // Skip hidden files
      if (entry.name.startsWith('.')) continue;

      const fullPath = await join(path, entry.name);

      const node: FileNode = {
        id: fullPath,
        name: entry.name,
        path: fullPath,
        type: entry.isDirectory ? 'folder' : 'file',
      };

      if (sort.startsWith('date')) {
         try {
             const metadata = await stat(fullPath);
             node.mtime = metadata.mtime;
         } catch (e) {
             console.warn(`Failed to stat ${fullPath}`, e);
         }
      }

      if (entry.isDirectory) {
        node.children = await readDirRecursive(fullPath, sort);
      }

      nodes.push(node);
    }

    // Sort: folders first, then files
    nodes.sort((a, b) => {
      if (a.type === 'folder' && b.type !== 'folder') return -1;
      if (a.type !== 'folder' && b.type === 'folder') return 1;

      if (sort === 'name') {
        return a.name.localeCompare(b.name);
      } else if (sort === 'date') {
        return (a.mtime?.getTime() || 0) - (b.mtime?.getTime() || 0);
      } else if (sort === 'date-desc') {
        return (b.mtime?.getTime() || 0) - (a.mtime?.getTime() || 0);
      }
      return 0;
    });

    return nodes;
  } catch (error) {
    console.error(`Error reading directory ${path}:`, error);
    return [];
  }
};

export const readFile = async (path: string): Promise<string> => {
  return await readTextFile(path);
};

export const writeFile = async (path: string, content: string): Promise<void> => {
  await writeTextFile(path, content);
};

export const createItem = async (path: string, type: 'file' | 'folder'): Promise<void> => {
  if (type === 'folder') {
    await mkdir(path, { recursive: true });
  } else {
    const parentDir = await dirname(path);
    await ensureDirectory(parentDir);
    // Write a newline to ensure the file is created with content, avoiding empty file issues
    await writeTextFile(path, '\n');
  }
};

export const renameItem = async (oldPath: string, newPath: string): Promise<void> => {
  await rename(oldPath, newPath);
};

export const deleteItem = async (path: string): Promise<void> => {
  try {
     const info = await stat(path);
     if (info.isDirectory) {
       await remove(path, { recursive: true });
     } else {
       await remove(path);
     }
  } catch (e) {
    console.error('Error deleting item:', e);
    throw e;
  }
};

export const copyItem = async (source: string, destination: string): Promise<void> => {
  await copyFile(source, destination);
};

export const revealItem = async (path: string): Promise<void> => {
    try {
        const parentDir = await dirname(path);
        await open(parentDir);
    } catch (e) {
        console.error('Failed to reveal item:', e);
    }
};

export const watchDirectory = async (path: string, callback: (event: any) => void) => {
  console.warn('File watching is temporarily disabled due to missing API support.');
  // Return a dummy cleanup function to satisfy the interface
  return () => {};
};
