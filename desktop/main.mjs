// Failed cloud connections must never open the old local data.
await import(process.argv.includes('--local-mode') ? './local-main.mjs' : './cloud-main.mjs');
