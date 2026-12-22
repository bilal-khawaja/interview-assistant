// The page to return to when leaving settings.
let lastPage = '/';

export function rememberPage(pathname: string): void {
    if (pathname === '/' || pathname === '/meetings' || pathname === '/ai') lastPage = pathname;
}

export function getLastPage(): string {
    return lastPage;
}
