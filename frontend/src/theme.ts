import type { ThemeConfig } from 'antd';

/** Bảng màu VCCONS (tương ứng bảng màu cam của Cam: peel → brand, peelSoft → brandSoft...). */
export const brand = {
  main: '#2f6fc0',
  hover: '#4a8ad6',
  active: '#1f4f8f',
  deep: '#173a6b',
  soft: '#eef4fc',
  tint: '#dde9f8',
  ring: '#b9d0f0',
  gold: '#f2a900',
  leaf: '#2f9e44',
  ink: '#172234',
  inkSoft: '#4f5d73',
  muted: '#8590a3',
  line: '#e4eaf3',
  canvas: '#f5f7fb',
} as const;

export const antdTheme: ThemeConfig = {
  cssVar: { key: 'vhr' },
  token: {
    colorPrimary: brand.main,
    colorLink: brand.active,
    colorSuccess: brand.leaf,
    colorWarning: '#fd7e14',
    colorError: '#e03131',
    colorInfo: brand.main,
    colorTextBase: brand.ink,
    colorBgLayout: brand.canvas,
    borderRadius: 8,
    fontFamily: "'Be Vietnam Pro', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    fontSize: 14,
    controlHeight: 36,
  },
  components: {
    Button: { primaryShadow: '0 4px 12px rgba(47, 111, 192, 0.28)', fontWeight: 500 },
    Table: {
      headerBg: brand.tint,
      headerColor: brand.ink,
      headerSplitColor: 'transparent',
      rowHoverBg: brand.soft,
      borderColor: '#edf1f7',
      cellPaddingBlock: 14,
      // Bảng nằm sát mép card (CSS dùng chung trong shell.css): header không bo góc riêng
      headerBorderRadius: 0,
    },
    Tabs: { itemColor: brand.inkSoft, inkBarColor: brand.main, horizontalItemGutter: 28 },
    Menu: { itemSelectedBg: brand.soft, itemSelectedColor: brand.active, itemBorderRadius: 8 },
    Card: { headerFontSize: 16 },
    Modal: { titleFontSize: 17 },
    Tag: { defaultBg: brand.soft },
  },
};
