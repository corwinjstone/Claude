'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import {
  AppBar, Box, Button, Container, Divider, Drawer, GlobalStyles, IconButton, List, ListItemButton, ListItemText, Popover, Toolbar, Tooltip, Typography, useColorScheme,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import PersonOutline from '@mui/icons-material/PersonOutline';
import { Logo } from './Logo';
import DarkMode from '@mui/icons-material/DarkModeOutlined';
import LightMode from '@mui/icons-material/LightModeOutlined';

// Two views, switched from the profile avatar: the seller's pages and the agent's console.
const SELLER_NAV = [
  { href: '/sell', label: 'Sell my home' },
  { href: '/seller/bids', label: 'Offers from agents' },
  { href: '/admin', label: 'Admin' },
];
const AGENT_NAV = [{ href: '/agent', label: 'Requests' }, { href: '/agent/profile', label: 'My profile' }];
// The agent console sits on a deeper blue than the seller pages (Housa agent designs), in the dark theme.
const AGENT_BLUE = '#003381';

/** The avatar in the top right. It shows who you are viewing as and switches between the seller and agent views. */
function ProfileMenu({ agentMode, agentName }: { agentMode: boolean; agentName: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const initials = agentName.split(' ').map((w) => w[0]).join('').slice(0, 2);
  return (
    <>
      <Tooltip title="Profile">
        <IconButton
          aria-label={agentMode ? `Profile: agent view, ${agentName}` : 'Profile: seller view'}
          aria-haspopup="dialog" aria-expanded={Boolean(anchor)} onClick={(e) => setAnchor(e.currentTarget)} sx={{ p: 0.5 }}
        >
          <Box sx={{ width: 40, height: 40, borderRadius: '50%', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: '0.9375rem', bgcolor: agentMode ? 'success.main' : 'm3.surfaceContainerLow', color: agentMode ? 'success.contrastText' : 'text.primary', border: 2, borderColor: 'text.primary' }}>
            {agentMode ? initials : <PersonOutline />}
          </Box>
        </IconButton>
      </Tooltip>
      <Popover
        anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': 'Profile', sx: { minWidth: 260, mt: 1, p: 2 } } as never }}
      >
        <Typography sx={{ fontSize: '0.75rem', fontWeight: 800, color: 'text.secondary' }}>Viewing as</Typography>
        <Typography sx={{ fontWeight: 800, fontSize: '1.0625rem' }}>{agentMode ? `${agentName}, agent` : 'Home seller'}</Typography>
        {agentMode && <Button component={Link} href="/agent/profile" onClick={() => setAnchor(null)} variant="outlined" fullWidth sx={{ mt: 2 }}>Your profile</Button>}
        <Button component={Link} href={agentMode ? '/sell' : '/agent'} onClick={() => setAnchor(null)} variant="contained" fullWidth sx={{ mt: agentMode ? 1 : 2 }}>
          {agentMode ? 'Switch to seller view' : 'Switch to agent view'}
        </Button>
      </Popover>
    </>
  );
}

function ThemeToggle() {
  const { mode, systemMode, setMode } = useColorScheme();
  const current = mode === 'system' ? systemMode : mode;
  if (!current) return <Box sx={{ width: 48 }} />;
  const next = current === 'dark' ? 'light' : 'dark';
  return (
    <Tooltip title={`Switch to ${next} theme`}>
      <IconButton aria-label={`Switch to ${next} theme`} onClick={() => setMode(next)}>
        {current === 'dark' ? <LightMode /> : <DarkMode />}
      </IconButton>
    </Tooltip>
  );
}

export function AppShell({ children, agentName }: { children: React.ReactNode; agentName: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const clean = path.replace(/\/$/, '') || '/';
  const agentMode = clean.startsWith('/agent');
  const NAV = agentMode ? AGENT_NAV : SELLER_NAV;
  // Exact page or a page under it. Every seller page after the listing belongs to "Offers from agents".
  const isActive = (href: string) => (href === '/seller/bids' ? clean.startsWith('/seller') : href === '/agent' ? clean === '/agent' || clean.startsWith('/agent/requests') : clean === href || clean.startsWith(`${href}/`));
  // The home page is a full-bleed brand page with its own header and footer.
  if (path === '/') {
    return (
      <>
        <Box component="a" href="#main" sx={{ position: 'absolute', left: 8, top: -64, zIndex: 2000, p: 1.5, borderRadius: 1, bgcolor: 'primary.main', color: 'primary.contrastText', '&:focus': { top: 8 } }}>Skip to main content</Box>
        <Box component="main" id="main" tabIndex={-1} sx={{ outline: 'none' }}>{children}</Box>
      </>
    );
  }

  return (
    <>
      <Box
        component="a"
        href="#main"
        sx={{
          position: 'absolute', left: 8, top: -64, zIndex: 2000, p: 1.5, borderRadius: 1,
          bgcolor: 'primary.main', color: 'primary.contrastText', '&:focus': { top: 8 },
        }}
      >
        Skip to main content
      </Box>
      {agentMode && <GlobalStyles styles={{ 'html.dark': { '--mui-palette-m3-surface': AGENT_BLUE, '--mui-palette-background-default': AGENT_BLUE } }} />}
      <AppBar position="sticky">
        <Toolbar sx={{ gap: 1 }}>
          <IconButton aria-label="Open menu" onClick={() => setOpen(true)} sx={{ display: { md: 'none' }, ml: -1 }}>
            <MenuIcon />
          </IconButton>
          <Box component={Link} href="/" aria-label="Housa home" sx={{ display: 'flex', color: 'text.primary', mr: 2, py: 0.5 }}>
            <Logo height={52} />
          </Box>
          <Box component="nav" aria-label="Main" sx={{ display: { xs: 'none', md: 'flex' }, gap: 0.5, flexGrow: 1 }}>
            {NAV.map((n) => (
              <Button
                key={n.href}
                component={Link}
                href={n.href}
                aria-current={isActive(n.href) ? 'page' : undefined}
                color="inherit"
                sx={{
                  color: 'text.primary', borderRadius: 0, px: 2,
                  boxShadow: (t) => (isActive(n.href) ? `inset 0 -3px 0 ${t.vars?.palette.success.main}` : 'none'),
                  fontWeight: 800,
                }}
              >
                {n.label}
              </Button>
            ))}
          </Box>
          <Box sx={{ flexGrow: { xs: 1, md: 0 } }} />
          <Typography variant="caption" sx={{ color: 'text.primary', display: { xs: 'none', sm: 'block' } }}>
            Prototype · dummy data
          </Typography>
          <ThemeToggle />
          <ProfileMenu agentMode={agentMode} agentName={agentName} />
        </Toolbar>
      </AppBar>
      <Drawer open={open} onClose={() => setOpen(false)} slotProps={{ paper: { sx: { width: 300, borderRadius: 0, bgcolor: 'm3.surfaceContainerLow' } } }}>
        <Box component="nav" aria-label="Main" sx={{ p: 1.5 }}>
          <Box sx={{ px: 2, py: 2, color: 'text.primary' }}><Logo height={64} /></Box>
          <List>
            {NAV.map((n) => (
              <ListItemButton
                key={n.href}
                component={Link}
                href={n.href}
                selected={isActive(n.href)}
                aria-current={isActive(n.href) ? 'page' : undefined}
                onClick={() => setOpen(false)}
                sx={{ borderRadius: '7px', minHeight: 56, '&.Mui-selected': { bgcolor: 'm3.secondaryContainer' } }}
              >
                <ListItemText primary={n.label} />
              </ListItemButton>
            ))}
          </List>
          <Divider sx={{ my: 1 }} />
          <Typography variant="caption" sx={{ px: 2, color: 'text.secondary' }}>Prototype · dummy data</Typography>
        </Box>
      </Drawer>
      <Box component="main" id="main" tabIndex={-1} sx={{ outline: 'none', pb: 8 }}>
        {children}
      </Box>
      <Box component="footer" sx={{ borderTop: 1, borderColor: 'divider', py: 3, bgcolor: 'm3.surfaceContainerLow' }}>
        <Container maxWidth="lg">
          <Typography variant="body2" color="text.secondary">
            Housa Technologies Inc. is a software platform, not a real estate brokerage. Housa does not set agent fees or act as anyone’s agent. This prototype uses made-up data.
          </Typography>
        </Container>
      </Box>
    </>
  );
}
