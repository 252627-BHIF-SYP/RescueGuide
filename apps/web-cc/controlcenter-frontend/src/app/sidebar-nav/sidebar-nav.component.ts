import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { MatIcon } from '@angular/material/icon';
import { AuthService } from '../services/auth.service';
import { EmergencyService } from '../services/emergency.service';

@Component({
  selector: 'app-sidebar-nav',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, MatIcon],
  templateUrl: './sidebar-nav.component.html',
  styleUrl: './sidebar-nav.component.scss',
})
export class SidebarNavComponent {
  public auth = inject(AuthService);
  public emergencyService = inject(EmergencyService);

  logout() {
    if (this.emergencyService.isActive()) {
      return;
    }
    this.auth.logout();
  }
}
