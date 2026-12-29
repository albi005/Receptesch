import {
  BookOpen,
  ChefHat,
  Clock,
  Dices,
  Heart,
  LogIn,
  LogOut,
  Menu,
  PlusCircle,
  Shield,
  Trophy,
  User as UserIcon,
  Utensils,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { useAuth } from './AuthProvider'

export function Navbar() {
  const { user, isAdmin, oidcConfigured, loginUrl, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)

  const closeMenu = () => setMenuOpen(false)

  useEffect(() => {
    setMenuOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!menuOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    const mediaQuery = window.matchMedia('(min-width: 961px)')
    const handleViewportChange = (event: MediaQueryListEvent) => {
      if (event.matches) setMenuOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    mediaQuery.addEventListener('change', handleViewportChange)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      mediaQuery.removeEventListener('change', handleViewportChange)
    }
  }, [menuOpen])

  const handleLogout = async () => {
    closeMenu()
    await logout()
    await navigate({ to: '/' })
  }

  return (
    <>
      <header className={`navbar ${menuOpen ? 'navbar-menu-open' : ''}`}>
        <div className="navbar-inner">
          <div className="navbar-top">
            <Link to="/" className="brand-link" onClick={closeMenu}>
              <span className="brand-icon">
                <ChefHat size={20} />
              </span>
              <span className="brand-text">
                <strong>Receptesch</strong>
                <small>Receptkönyv</small>
              </span>
            </Link>

            <button
              type="button"
              className="nav-toggle"
              aria-label={menuOpen ? 'Menü bezárása' : 'Menü megnyitása'}
              aria-expanded={menuOpen}
              aria-controls="primary-navigation"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>

          <div id="primary-navigation" className={`navbar-menu ${menuOpen ? 'open' : ''}`}>
            <nav className="nav-links" aria-label="Fő navigáció">
              <Link
                to="/"
                activeOptions={{ exact: true }}
                activeProps={{ className: 'nav-link active' }}
                inactiveProps={{ className: 'nav-link' }}
                onClick={closeMenu}
              >
                <Utensils size={15} /> Receptek
              </Link>
              <Link
                to="/toplist"
                activeProps={{ className: 'nav-link active' }}
                inactiveProps={{ className: 'nav-link' }}
                onClick={closeMenu}
              >
                <Trophy size={15} /> Toplista
              </Link>
              <Link
                to="/recent"
                activeProps={{ className: 'nav-link active' }}
                inactiveProps={{ className: 'nav-link' }}
                onClick={closeMenu}
              >
                <Clock size={15} /> Legfrissebbek
              </Link>
              <Link
                to="/random"
                activeProps={{ className: 'nav-link active' }}
                inactiveProps={{ className: 'nav-link' }}
                onClick={closeMenu}
              >
                <Dices size={15} /> Véletlen
              </Link>

              {user && (
                <>
                  <Link
                    to="/favorites"
                    activeProps={{ className: 'nav-link active' }}
                    inactiveProps={{ className: 'nav-link' }}
                    onClick={closeMenu}
                  >
                    <Heart size={15} /> Kedvenceim
                  </Link>
                  <Link
                    to="/my-recipes"
                    activeProps={{ className: 'nav-link active' }}
                    inactiveProps={{ className: 'nav-link' }}
                    onClick={closeMenu}
                  >
                    <BookOpen size={15} /> Saját receptjeim
                  </Link>
                  <Link
                    to="/recipes/new"
                    activeProps={{ className: 'nav-link nav-link-accent active' }}
                    inactiveProps={{ className: 'nav-link nav-link-accent' }}
                    onClick={closeMenu}
                  >
                    <PlusCircle size={15} /> Új recept
                  </Link>
                </>
              )}

              {isAdmin && (
                <Link
                  to="/admin"
                  activeProps={{ className: 'nav-link active' }}
                  inactiveProps={{ className: 'nav-link' }}
                  onClick={closeMenu}
                >
                  <Shield size={15} /> Admin
                </Link>
              )}
            </nav>

            <div className="nav-actions">
              {user ? (
                <>
                  <Link to="/profile" className="user-pill" title="Profilom" onClick={closeMenu}>
                    <UserIcon size={14} />
                    <span>{user.displayName}</span>
                    {user.role === 'ADMIN' && <span className="role-chip">Admin</span>}
                  </Link>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void handleLogout()}
                  >
                    <LogOut size={14} /> Kilépés
                  </button>
                </>
              ) : oidcConfigured ? (
                <a
                  href={loginUrl(location.pathname)}
                  className="btn btn-primary btn-sm"
                  onClick={closeMenu}
                >
                  <LogIn size={14} /> Bejelentkezés AuthSCH-val
                </a>
              ) : (
                <Link
                  to="/login"
                  search={{ returnTo: location.pathname }}
                  className="btn btn-primary btn-sm"
                  onClick={closeMenu}
                >
                  <LogIn size={14} /> Bejelentkezés
                </Link>
              )}
            </div>
          </div>
        </div>
      </header>

      {menuOpen && <div className="navbar-backdrop" onClick={closeMenu} aria-hidden="true" />}
    </>
  )
}
