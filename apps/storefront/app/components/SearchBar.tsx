'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { searchProducts } from '@/app/lib/api';
import { productDisplayName } from '@/app/lib/productName';
import { cheapestBuyableVariant } from '@/app/lib/variants';
import type { Product } from '@/app/lib/types';
import PriceTag from './PriceTag';
import ProductThumb from './ProductThumb';

const MIN_CHARS = 2;
const DEBOUNCE_MS = 250;
const MAX_SUGGESTIONS = 6;
// ponytail: out-of-stock matches are dropped here, so fetch extra to still fill
// the list. A term with 24+ sold-out top matches shows nothing; filter in the
// search API if that happens.
const FETCH_SIZE = 24;

/**
 * Search box with product suggestions. Submitting navigates to /search?q=…
 * (client navigation), where a server component fetches /products/search; the
 * dropdown reads the same endpoint. Kept controlled so the header input
 * reflects the active query when on the search page.
 *
 * <p><strong>Clearing it goes back to the shop.</strong> Emptying the box used
 * to do nothing at all — submit returned early on a blank term — so someone
 * who cleared their search sat on the old results with an empty input, which
 * reads as a page that failed to refresh. An empty submit now leaves the
 * search behind, and so does the native clear (✕).
 */
export default function SearchBar() {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Product[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const locale = useLocale();
  const t = useTranslations('searchBar');
  const tc = useTranslations('common');

  // Whether a search is what the page is currently showing. Clearing the box
  // only navigates when there is a search TO leave — on the shop or a category
  // page an empty box is just an empty box.
  const activeQuery = params.get('q');

  // Seed from URL when landing on /search?q=…
  useEffect(() => {
    setQ(params.get('q') ?? '');
  }, [params]);

  const term = q.trim();
  const searchHref = `/search?q=${encodeURIComponent(term)}`;

  useEffect(() => {
    setActive(-1);
    // `open` is only set by typing, so a query seeded from the URL fetches nothing.
    if (!open || term.length < MIN_CHARS) {
      setItems([]);
      return;
    }
    // Aborting on the next keystroke stops a slow reply overwriting a newer one.
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchProducts(term, 0, FETCH_SIZE, {}, { signal: controller.signal })
        .then((page) => {
          if (controller.signal.aborted) return;
          setItems(
            page.content
              .filter((p) => cheapestBuyableVariant(p))
              .slice(0, MAX_SUGGESTIONS),
          );
          setActive(-1);
        })
        .catch(() => {
          if (!controller.signal.aborted) setItems([]);
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, open]);

  // The native ✕ inside <input type="search"> fires a `search` event, and
  // nothing else does on a clear — which is why this is not done in onChange:
  // there, backspacing over an old term to type a new one would fire on every
  // keystroke and yank the customer back to the shop mid-word.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const onNativeSearch = () => {
      if (input.value.trim() === '' && activeQuery) router.push('/');
    };
    input.addEventListener('search', onNativeSearch);
    return () => input.removeEventListener('search', onNativeSearch);
  }, [activeQuery, router]);

  const show = open && term.length >= MIN_CHARS && items.length > 0;
  // Option order: the products, then "see all results".
  const hrefs = [...items.map((p) => `/product/${p.slug}`), searchHref];

  function close() {
    setOpen(false);
    inputRef.current?.blur(); // also dismisses the mobile keyboard
  }

  function go(href: string) {
    close();
    router.push(href);
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (term) go(searchHref);
    // Cleared deliberately: show the shop again rather than stale results.
    else if (activeQuery) router.push('/');
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!show) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      // Cycles through -1 (the input itself) and every option.
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const count = hrefs.length + 1;
      setActive((i) => ((i + 1 + step + count) % count) - 1);
    } else if (e.key === 'Escape') {
      e.preventDefault(); // otherwise type="search" also clears the text
      setOpen(false);
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      go(hrefs[active]);
    }
  }

  const option = (i: number) => ({
    id: `search-option-${i}`,
    role: 'option',
    'aria-selected': i === active,
  });

  return (
    <form className="search-form" role="search" onSubmit={onSubmit}>
      <input
        ref={inputRef}
        type="search"
        name="q"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
        placeholder={t('placeholder')}
        aria-label={t('ariaInput')}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={show}
        aria-controls="search-suggestions"
        aria-activedescendant={
          show && active >= 0 ? `search-option-${active}` : undefined
        }
        autoComplete="off"
      />
      <button type="submit" aria-label={tc('search')}>
        {tc('search')}
      </button>
      {show && (
        <ul
          className="search-suggestions"
          id="search-suggestions"
          role="listbox"
          // Keeps focus on the input, so blur doesn't remove the list mid-tap.
          onMouseDown={(e) => e.preventDefault()}
        >
          {items.map((p, i) => {
            const variant = cheapestBuyableVariant(p);
            return (
              <li key={p.id} {...option(i)}>
                <Link href={hrefs[i]} tabIndex={-1} onClick={close}>
                  <span className="suggestion-thumb" aria-hidden>
                    <ProductThumb product={p} />
                  </span>
                  <span className="suggestion-name">
                    {productDisplayName(p, locale)}
                  </span>
                  {variant && (
                    <PriceTag
                      sellingPrice={variant.sellingPrice}
                      mrp={variant.mrp}
                    />
                  )}
                </Link>
              </li>
            );
          })}
          <li {...option(items.length)}>
            <Link href={searchHref} tabIndex={-1} onClick={close}>
              {t('seeAll', { q: term })}
            </Link>
          </li>
        </ul>
      )}
    </form>
  );
}
