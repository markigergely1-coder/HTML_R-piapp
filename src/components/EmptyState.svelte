<script lang="ts">
  /** Üres lista vagy oldal: mi hiányzik, és mi a következő lépés. */
  interface Props {
    icon: string;
    title: string;
    text?: string;
    /** A következő lépés: link (`href`) vagy helyben futó művelet (`onclick`). */
    action?: { label: string; href?: string; onclick?: () => void };
  }
  let { icon, title, text, action }: Props = $props();
</script>

<div class="card-soft p-8 text-center fade-up" style="border-radius:22px">
  <div class="text-3xl mb-2" aria-hidden="true">{icon}</div>
  <p class="text-[15px] font-semibold text-fg-1">{title}</p>
  {#if text}
    <p class="text-[13px] text-fg-3 mt-1 max-w-[300px] mx-auto">{text}</p>
  {/if}
  {#if action?.href}
    <a href={action.href} class="empty-action">{action.label}</a>
  {:else if action}
    <button type="button" class="empty-action" onclick={action.onclick}>{action.label}</button>
  {/if}
</div>

<style>
  .empty-action {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-top: 16px;
    padding: 0 20px;
    border: 0;
    border-radius: 9999px;
    background: var(--accent);
    color: #fff;
    font-size: 14px;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
  }
  .empty-action:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
