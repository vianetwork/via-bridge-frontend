import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Testing Library unmounts after each test only with globals enabled. This project imports from vitest instead.
afterEach(cleanup);
