import { useEffect, useEffectEvent } from 'react';

type Target = Window | Document;
type EventOf<K extends string> = K extends keyof WindowEventMap ? WindowEventMap[K] : K extends keyof DocumentEventMap ? DocumentEventMap[K] : Event;

export function useEventListener<K extends string>(
  target: Target,
  type: K,
  handler: (event: EventOf<K>) => void,
  { capture = false, enabled = true }: { capture?: boolean; enabled?: boolean } = {},
) {
  const onEvent = useEffectEvent((event: Event) => handler(event as EventOf<K>));
  useEffect(() => {
    if (!enabled) return;
    const listener = (event: Event) => onEvent(event);
    target.addEventListener(type, listener, capture);
    return () => target.removeEventListener(type, listener, capture);
  }, [target, type, capture, enabled]);
}
