#!/usr/bin/env node
/**
 * Rewrite attribution parameters on serqo.io links in a README that is about to be packaged.
 *
 * Repository READMEs use `utm_source=github&utm_medium=readme`. Registry package pages render the
 * same README, so populating the \"homepage\" link with GitHub attribution would misreport npm or
 * PyPI clicks. Run this script in CI immediately before packing/publishing to rewrite only
 * `https://serqo.io` links outside code fences. The working tree copy is modified in place in the
 * ephemeral CI workspace and must not be committed.
 *
 * Usage: node scripts/rewrite-readme-utm.mjs <source> <medium> <campaign> [file]
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [source, medium, campaign, file = 'README.md'] = process.argv.slice(2);
const token = /^[a-z0-9][a-z0-9-]*$/;
if (!source || !medium || !campaign || ![source, medium, campaign].every((value) => token.test(value))) {
  console.error('Usage: node scripts/rewrite-readme-utm.mjs <source> <medium> <campaign> [file]');
  process.exit(1);
}

/**
 * Replace UTM source/medium/campaign on a single serqo.io URL while preserving path, other params and hash.
 * README-position utm_content/utm_term are dropped so package attribution is not mixed with README label positions.
 */
function rewriteUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return raw;
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'serqo.io') return raw;
  const hashIndex = raw.indexOf('#');
  const beforeHash = hashIndex === -1 ? raw : raw.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : raw.slice(hashIndex);
  const queryIndex = beforeHash.indexOf('?');
  const base = queryIndex === -1 ? beforeHash : beforeHash.slice(0, queryIndex);
  const params = new URLSearchParams(queryIndex === -1 ? '' : beforeHash.slice(queryIndex + 1));
  params.set('utm_source', source);
  params.set('utm_medium', medium);
  params.set('utm_campaign', campaign);
  params.delete('utm_content');
  params.delete('utm_term');
  return `${base}?${params.toString()}${hash}`;
}

/** Rewrite markdown links and autolinks line by line, skipping fenced code blocks. */
function rewriteMarkdown(text) {
  let inFence = false;
  return text.split('\n').map((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;
    const withLinks = line.replace(/(\]\()(https:\/\/serqo\.io[^)\s]*)/g, (_match, prefix, url) => `${prefix}${rewriteUrl(url)}`);
    return withLinks.replace(/<(https:\/\/serqo\.io[^>\s]*)>/g, (_match, url) => `<${rewriteUrl(url)}>`);
  }).join('\n');
}

const original = readFileSync(file, 'utf8');
const updated = rewriteMarkdown(original);
if (updated !== original) writeFileSync(file, updated);
