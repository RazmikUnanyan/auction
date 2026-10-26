"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

// Состояние страницы, которое переживает уход и возврат ("Назад" из карточки
// машины, переход по сайдбару, перезагрузка) в пределах вкладки браузера.
// Значение восстанавливается после монтирования — на сервере sessionStorage
// нет, иначе разметка разошлась бы с серверной. Хранилище может быть
// недоступно (приватный режим и т.п.) — тогда это обычный useState.
type Options<T> = {
  // Превращает сохранённое значение обратно в T; undefined — оставить начальное
  // (данные битые или устарели).
  parse?: (raw: unknown) => T | undefined;
  serialize?: (value: T) => unknown;
};

export function useSessionState<T>(key: string, initial: T, options: Options<T> = {}): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState(initial);
  const optionsRef = useRef(options);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw !== null) {
        const parse = optionsRef.current.parse ?? ((v: unknown) => v as T);
        const next = parse(JSON.parse(raw));
        if (next !== undefined) setValue(next);
      }
    } catch {
      // хранилище недоступно или данные битые — остаётся начальное значение
    }
  }, [key]);

  // Пишем в хранилище только при изменении пользователем, а не эффектом по
  // value: иначе начальное значение затёрло бы сохранённое до того, как его
  // прочитают (в dev React запускает эффекты дважды).
  const set = useCallback<Dispatch<SetStateAction<T>>>(
    (action) =>
      setValue((prev) => {
        const next = typeof action === "function" ? (action as (p: T) => T)(prev) : action;
        try {
          const serialize = optionsRef.current.serialize ?? ((v: T) => v);
          sessionStorage.setItem(key, JSON.stringify(serialize(next)));
        } catch {
          // не сохранилось — значение просто сбросится при возврате
        }
        return next;
      }),
    [key]
  );

  return [value, set];
}

// Позиция прокрутки окна: запоминается при прокрутке и восстанавливается после
// монтирования, когда восстановленные фильтры уже отрисовали нужные строки.
// До восстановления позицию не пишем — роутер при переходе сам прокручивает
// страницу наверх, и этот 0 затёр бы сохранённое значение.
export function useSessionScroll(key: string) {
  useEffect(() => {
    let saved: number | null = null;
    try {
      const raw = sessionStorage.getItem(key);
      saved = raw === null ? null : Number(raw);
    } catch {
      // хранилище недоступно — прокрутку не восстанавливаем
    }
    let ready = false;
    let frame = 0;
    // Два кадра: первый — React дорисовывает восстановленное состояние, второй — уже с нужной высотой.
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (saved !== null && Number.isFinite(saved)) window.scrollTo(0, saved);
        ready = true;
      });
    });

    let pending = 0;
    function onScroll() {
      if (!ready || pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        try {
          sessionStorage.setItem(key, String(Math.round(window.scrollY)));
        } catch {
          // не сохранилось — не страшно
        }
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(pending);
      window.removeEventListener("scroll", onScroll);
    };
  }, [key]);
}
