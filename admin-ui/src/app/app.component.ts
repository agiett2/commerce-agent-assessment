import { Component, signal } from '@angular/core';
import { ChatPanel } from './chat/components/chat-panel/chat-panel.component';
import { OrdersPanel } from './orders/components/orders-panel/orders-panel.component';
import { ProductsPanel } from './products/components/products-panel/products-panel.component';
import { WorkflowsPage } from './workflows/components/workflows-page/workflows-page.component';

type Page = 'dashboard' | 'workflows';

/** The page named in the address, such as `#workflows`. The dashboard when there is none. */
const pageInAddress = (): Page => (location.hash === '#workflows' ? 'workflows' : 'dashboard');

/**
 * The admin app: the dashboard with recent orders, products and the chat with the store assistant,
 * and the workflow builder. The address hash says which one shows, so each can be bookmarked.
 */
@Component({
  selector: 'app-root',
  imports: [ChatPanel, OrdersPanel, ProductsPanel, WorkflowsPage],
  template: `
    <header>
      <div class="container">
        <h1>⚙️ Admin Control Panel</h1>
        <nav>
          <a
            href="#"
            [attr.aria-current]="page() === 'dashboard' ? 'page' : null"
            (click)="go('dashboard', $event)"
          >
            Dashboard
          </a>
          <a
            href="#workflows"
            [attr.aria-current]="page() === 'workflows' ? 'page' : null"
            (click)="go('workflows', $event)"
          >
            Workflows
          </a>
          <a href="/">View Store</a>
        </nav>
      </div>
    </header>
    @if (page() === 'workflows') {
      <main class="container single">
        <!-- Loaded on demand, so the dashboard does not download the builder. -->
        @defer {
          <app-workflows-page class="section" />
        } @loading (minimum 200ms) {
          <p class="section notice">Loading workflows...</p>
        }
      </main>
    } @else {
      <main class="container">
        <app-orders-panel class="section" />
        <app-products-panel class="section" />
        <app-chat-panel class="section" />
      </main>
    }
  `,
  styleUrl: './app.component.css',
  host: { '(window:hashchange)': 'page.set(pageInAddress())' },
})
export class App {
  protected readonly page = signal<Page>(pageInAddress());
  protected readonly pageInAddress = pageInAddress;

  /** Shows a page and puts it in the address, without reloading. */
  protected go(page: Page, event: Event): void {
    event.preventDefault();
    history.pushState(
      null,
      '',
      page === 'workflows' ? '#workflows' : location.pathname + location.search,
    );
    this.page.set(page);
  }
}
