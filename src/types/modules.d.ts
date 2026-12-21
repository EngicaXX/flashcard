// Dichiarazioni minime per plugin markdown-it senza tipi propri.
declare module 'markdown-it-mark' {
  import type MarkdownIt from 'markdown-it';
  const plugin: MarkdownIt.PluginSimple;
  export default plugin;
}
declare module 'markdown-it-ins' {
  import type MarkdownIt from 'markdown-it';
  const plugin: MarkdownIt.PluginSimple;
  export default plugin;
}
declare module 'markdown-it-container' {
  import type MarkdownIt from 'markdown-it';
  const plugin: MarkdownIt.PluginWithParams;
  export default plugin;
}

declare module 'turndown-plugin-gfm' {
  import type TurndownService from 'turndown';
  type Plugin = (s: TurndownService) => void;
  export const gfm: Plugin;
  export const tables: Plugin;
  export const strikethrough: Plugin;
  export const taskListItems: Plugin;
}
