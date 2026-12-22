/** @type {import('@bacons/apple-targets').Config} */
module.exports = {
  type: 'widget',
  name: 'FriktWidget',
  displayName: 'FRIKT',
  deploymentTarget: '17.0',
  // The app saves your communities here and the widget reads them (the widget could not see them without this)
  entitlements: {
    'com.apple.security.application-groups': ['group.com.frikt.app'],
  },
  colors: {
    $accent: { light: '#FF7A59', dark: '#FF7A59' },
    $widgetBackground: { light: '#FFFFFF', dark: '#1C1C1E' },
  },
};
