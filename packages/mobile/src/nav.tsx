import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { canvas, ink, space, useTheme } from './theme';
import { Icon, type IconName } from './ui';

/**
 * A small navigator: bottom tabs, with screens pushed on top of them. The apps have a handful
 * of screens, so this keeps them free of a navigation library and its native setup.
 */

export interface Tab {
  key: string;
  label: string;
  icon: IconName;
  iconActive: IconName;
  render: () => ReactNode;
  /** A dot on the tab, for example unread notices. */
  badge?: number;
}

interface Pushed {
  id: number;
  title: string;
  render: () => ReactNode;
}

interface Nav {
  push: (title: string, render: () => ReactNode) => void;
  pop: () => void;
  popToTop: () => void;
  setTab: (key: string) => void;
}

const NavContext = createContext<Nav | null>(null);
const InStack = createContext(false);

export function useNav(): Nav {
  const n = useContext(NavContext);
  if (!n) throw new Error('useNav needs the Navigator');
  return n;
}

/** True inside a pushed screen, whose header already sits below the status bar. */
export const useInStack = () => useContext(InStack);

let nextId = 1;

export function Navigator({ tabs }: { tabs: Tab[] }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState(tabs[0]?.key ?? '');
  const [stack, setStack] = useState<Pushed[]>([]);

  const nav = useMemo<Nav>(
    () => ({
      push: (title, render) => setStack((s) => [...s, { id: nextId++, title, render }]),
      pop: () => setStack((s) => s.slice(0, -1)),
      popToTop: () => setStack([]),
      setTab: (key) => {
        setStack([]);
        setTab(key);
      },
    }),
    [],
  );

  const onBack = useCallback(() => {
    if (stack.length) {
      nav.pop();
      return true;
    }
    if (tab !== tabs[0]?.key) {
      setTab(tabs[0]?.key ?? '');
      return true;
    }
    return false;
  }, [stack.length, nav, tab, tabs]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
    return () => sub.remove();
  }, [onBack]);

  const current = tabs.find((t) => t.key === tab) ?? tabs[0];
  const top = stack.at(-1);

  return (
    <NavContext.Provider value={nav}>
      <View style={{ flex: 1, backgroundColor: canvas }}>
        {/* Tabs stay mounted underneath so their scroll position survives a push. */}
        <View style={{ flex: 1, display: top ? 'none' : 'flex' }}>{current?.render()}</View>
        {stack.map((p) => (
          <View
            key={p.id}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: canvas, display: p === top ? 'flex' : 'none' },
            ]}
          >
            <View style={[styles.stackHeader, { paddingTop: insets.top + 6 }]}>
              <Pressable
                onPress={nav.pop}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Back"
                style={styles.back}
              >
                <Icon name="chevron-back" size={24} color={theme.brand[700]} />
              </Pressable>
              <Text style={styles.stackTitle} numberOfLines={1}>
                {p.title}
              </Text>
              <View style={{ width: 36 }} />
            </View>
            <InStack.Provider value>
              <View style={{ flex: 1 }}>{p.render()}</View>
            </InStack.Provider>
          </View>
        ))}
        {top ? null : (
          <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
            {tabs.map((t) => {
              const on = t.key === current?.key;
              return (
                <Pressable
                  key={t.key}
                  onPress={() => nav.setTab(t.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={t.label}
                  style={styles.tab}
                >
                  <View style={[styles.tabIcon, on ? { backgroundColor: theme.brand[50] } : null]}>
                    <Icon
                      name={on ? t.iconActive : t.icon}
                      size={22}
                      color={on ? theme.brand[600] : ink[400]}
                    />
                    {t.badge ? (
                      <View style={styles.dot}>
                        <Text style={styles.dotText}>{t.badge > 9 ? '9+' : t.badge}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={[styles.tabLabel, { color: on ? theme.brand[700] : ink[500] }]}>
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    </NavContext.Provider>
  );
}

const styles = StyleSheet.create({
  stackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.sm,
    paddingBottom: 10,
    backgroundColor: '#fff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: ink[200],
  },
  back: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  stackTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600', color: ink[900] },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: ink[200],
    paddingTop: 8,
    shadowColor: '#0f172a',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
    elevation: 8,
  },
  tab: { flex: 1, alignItems: 'center', gap: 3 },
  tabIcon: { paddingHorizontal: 18, paddingVertical: 4, borderRadius: 999 },
  tabLabel: { fontSize: 11, fontWeight: '600' },
  dot: {
    position: 'absolute',
    top: -2,
    right: 6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#ef4444',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotText: { color: '#fff', fontSize: 10, fontWeight: '700' },
});
