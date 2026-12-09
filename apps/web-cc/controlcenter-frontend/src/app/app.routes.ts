import { Routes, Router, CanDeactivateFn } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from './services/auth.service';
import { EmergencyService } from './services/emergency.service';
import { Login } from './login/login';
import { Signup } from './signup/signup';
import { Logout } from './logout/logout';
import { InstructionMenu } from './instruction-menu/instruction-menu';
import { EmergencyPage } from './emergency-page/emergency-page';
import { Dashboard } from './dashboard/dashboard';
import { MainLayoutComponent } from './main-layout/main-layout.component';

const authGuard = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isLoggedIn() ? true : router.parseUrl('/login');
};

const logoutGuard = () => {
  const auth = inject(AuthService);
  const emergencyService = inject(EmergencyService);
  const router = inject(Router);

  if (emergencyService.isActive()) {
    return router.parseUrl('/emergency-page');
  }
  auth.logout(false);
  return router.parseUrl('/login');
};

const dashboardDeactivateGuard: CanDeactivateFn<Dashboard> = (component) =>
  component.canDeactivate();

const emergencyPageDeactivateGuard: CanDeactivateFn<EmergencyPage> = (component) =>
  component.canDeactivate();

export const routes: Routes = [
  // Fullscreen standalone pages (No sidebar navigation)
  { path: 'login', component: Login },
  { path: 'signup', component: Signup },
  { path: 'logout', component: Logout, canActivate: [logoutGuard] },
  {
    path: 'emergency-page',
    component: EmergencyPage,
    canActivate: [authGuard],
    canDeactivate: [emergencyPageDeactivateGuard],
  },

  // Dispatched operational pages (with Dispatcher Sidebar Navigation Rail)
  {
    path: '',
    component: MainLayoutComponent,
    canActivate: [authGuard],
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      { path: 'dashboard', component: Dashboard, canDeactivate: [dashboardDeactivateGuard] },
      { path: 'instruction-menu', component: InstructionMenu },
    ],
  },
  { path: '**', redirectTo: '' },
];
