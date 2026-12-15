// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {RiskEngine} from "../src/RiskEngine.sol";
import {RWAFactory} from "../src/RWAFactory.sol";
import {RWAAssetToken} from "../src/RWAAssetToken.sol";
import {DefiLendingVault} from "../src/DefiLendingVault.sol";
import {RWAMarketplace} from "../src/RWAMarketplace.sol";
import {AssetOnboarding} from "../src/AssetOnboarding.sol";
import {AssetOnboardingLens} from "../src/AssetOnboardingLens.sol";

/// @notice Deploys and seeds the full RWA DeFi stack (SPEC "Deployment order" steps 1-10), then appends
/// asset onboarding (docs/ONBOARDING-SPEC.md 2.5, steps 11-12). Optional env: VALIDATOR_ADDRESS (non-31337).
/// Usage:
///   PRIVATE_KEY=0x... [MATURITY_DELAY=600] [VALIDATOR_ADDRESS=0x...] forge script script/Deploy.s.sol:Deploy --rpc-url <rpc> --broadcast
/// Writes ../deployments/<chainId>.json (relative to the contracts root) only when broadcasting; a dry run
/// (no --broadcast) and forge tests never touch it.
/// Public-chain safety (any chain id other than 31337): demo personas are not seeded, and the run reverts if the
/// deployer or VALIDATOR_ADDRESS is one of anvil's ten well-known default accounts (their keys are public), or if
/// VALIDATOR_ADDRESS equals the deployer (AssetOnboarding forbids admin == validator).
contract Deploy is Script {
    struct Deployed {
        MockUSDC usdc;
        ComplianceRegistry registry;
        RiskEngine risk;
        RWAFactory factory;
        RWAAssetToken inv;
        RWAAssetToken gold;
        DefiLendingVault vault;
        RWAMarketplace market;
        AssetOnboarding onboarding; // appended (docs/ONBOARDING-SPEC.md 2.5)
        AssetOnboardingLens onboardingLens; // appended (spec 2.1: paged views)
    }

    function run() external returns (Deployed memory) {
        return deploy(
            vm.envUint("PRIVATE_KEY"), vm.envOr("MATURITY_DELAY", uint256(600)), vm.envOr("VALIDATOR_ADDRESS", address(0))
        );
    }

    /// @notice Same as `run()` with the env inputs as arguments (lets tests exercise it without process env).
    /// `validatorAddr` is ignored on 31337 (the anvil validation desk is seeded instead).
    function deploy(uint256 pk, uint256 maturityDelay, address validatorAddr) public returns (Deployed memory d) {
        address admin = vm.addr(pk);
        uint256 deployBlock = block.number;
        if (block.chainid != 31337) {
            require(!isAnvilDefault(admin), "Deploy: PRIVATE_KEY is a public anvil key; use a fresh testnet wallet");
            require(!isAnvilDefault(validatorAddr), "Deploy: VALIDATOR_ADDRESS is a public anvil account");
            require(validatorAddr != admin, "Deploy: VALIDATOR_ADDRESS must differ from the deployer (admin)");
        }

        vm.startBroadcast(pk);

        // 1-3. Core infrastructure
        d.usdc = new MockUSDC();
        d.registry = new ComplianceRegistry(admin, true);
        d.risk = new RiskEngine(admin);

        // 4. Factory + the two MVP assets
        d.factory = new RWAFactory(admin);
        d.inv = RWAAssetToken(
            d.factory.createAsset(
                "Invoice ACME",
                "INV-ACME",
                address(d.usdc),
                address(d.registry),
                admin,
                100_000e18,
                1e6,
                uint64(block.timestamp + maturityDelay),
                keccak256("ipfs://INV-ACME-legal-pack")
            )
        );
        d.gold = RWAAssetToken(
            d.factory.createAsset(
                "Tokenized Gold 1g",
                "GOLD-1G",
                address(d.usdc),
                address(d.registry),
                admin,
                1_000e18,
                0,
                type(uint64).max,
                keccak256("ipfs://GOLD-1G-vault-audit")
            )
        );

        // 5-6. Lending vault and marketplace
        d.vault = new DefiLendingVault(address(d.usdc), address(d.registry), address(d.risk), admin);
        d.market = new RWAMarketplace(address(d.usdc), address(d.registry), address(d.risk));

        // 7. Vault is a system address (may hold tokens without KYC)
        d.registry.setSystem(address(d.vault), true);

        // 8. Risk configuration and gold spot price
        d.risk.setConfig(
            address(d.inv),
            RiskEngine.Config({
                kind: RiskEngine.Kind.CashFlow,
                listed: true,
                maxLtvBps: 8000,
                liqThresholdBps: 8500,
                liqBonusBps: 500,
                discountRateBps: 1200,
                pdBps: 200,
                lgdBps: 6000,
                maxPriceAge: 0
            })
        );
        d.risk.setConfig(
            address(d.gold),
            RiskEngine.Config({
                kind: RiskEngine.Kind.Commodity,
                listed: true,
                maxLtvBps: 7500,
                liqThresholdBps: 8000,
                liqBonusBps: 500,
                discountRateBps: 0,
                pdBps: 0,
                lgdBps: 0,
                maxPriceAge: 86400
            })
        );
        d.risk.setPrice(address(d.gold), 65e6);

        // 9. Deployer self-KYC, mint supply + USDC, approve and list on the marketplace
        d.registry.setKYC(admin, true, uint64(block.timestamp + 365 days), keccak256("deployer-spv-kyc"));
        d.inv.mintAsset(admin, 100_000e18);
        d.gold.mintAsset(admin, 1_000e18);
        d.usdc.mint(admin, 1_000_000e6);
        d.usdc.approve(address(d.market), type(uint256).max);
        d.inv.approve(address(d.market), 10_000e18);
        d.gold.approve(address(d.market), 500e18);
        d.market.list(address(d.inv), 10_000e18, 0.98e6);
        d.market.list(address(d.gold), 500e18, 65e6);

        // 11. Asset onboarding (appended after every existing step; existing addresses unchanged).
        //     AssetOnboardingLens holds the paged views (spec 2.1, EIP-170 size limit).
        d.onboarding = new AssetOnboarding(
            admin, admin, address(d.usdc), address(d.registry), address(d.risk), address(d.factory)
        );
        d.onboardingLens = new AssetOnboardingLens(address(d.onboarding));
        d.factory.grantRole(d.factory.DEFAULT_ADMIN_ROLE(), address(d.onboarding)); // createAsset gate
        d.risk.grantRole(d.risk.RISK_ADMIN(), address(d.onboarding)); // list new tokens

        // 12. Local demo personas (anvil default accounts 3, 4, 5; public test addresses).
        //     Nothing is pre-KYC'd, pre-approved or pre-submitted: the human walks the full journey.
        if (block.chainid == 31337) {
            address issuerCo = 0x90F79bf6EB2c4f870365E785982E1f101E93b906; // account 3: Harbor Metalworks Ltd
            address debtorCo = 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65; // account 4: Summit Construction Co
            address validator = 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc; // account 5: Platform validation desk (admin team)
            d.onboarding.grantRole(d.onboarding.VALIDATOR_ROLE(), validator);
            d.usdc.mint(issuerCo, 10_000e6);
            d.usdc.mint(debtorCo, 100_000e6);
            d.usdc.mint(validator, 1_000e6);
        } else if (validatorAddr != address(0)) {
            // Public chains: only an explicitly supplied validator; no personas, no USDC to anyone.
            d.onboarding.grantRole(d.onboarding.VALIDATOR_ROLE(), validatorAddr);
        }

        vm.stopBroadcast();

        // 10. Persist addresses for the web app (real broadcasts only, so a dry run cannot leave a bogus file).
        if (vm.isContext(VmSafe.ForgeContext.ScriptBroadcast) || vm.isContext(VmSafe.ForgeContext.ScriptResume)) {
            _write(d, deployBlock);
        }
    }

    /// @notice True for anvil's ten default accounts (indices 0-9 of the public test mnemonic).
    function isAnvilDefault(address a) public pure returns (bool) {
        return a == 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266 || a == 0x70997970C51812dc3A010C7d01b50e0d17dc79C8
            || a == 0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC || a == 0x90F79bf6EB2c4f870365E785982E1f101E93b906
            || a == 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65 || a == 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc
            || a == 0x976EA74026E726554dB657fA54763abd0C3a0aa9 || a == 0x14dC79964da2C08b23698B3D3cc7Ca32193d9955
            || a == 0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f || a == 0xa0Ee7A142d267C1f36714E4a8F75612F20a79720;
    }

    function _write(Deployed memory d, uint256 deployBlock) internal {
        string memory k = "deployment";
        vm.serializeUint(k, "chainId", block.chainid);
        vm.serializeUint(k, "deployBlock", deployBlock);
        vm.serializeAddress(k, "MockUSDC", address(d.usdc));
        vm.serializeAddress(k, "ComplianceRegistry", address(d.registry));
        vm.serializeAddress(k, "RiskEngine", address(d.risk));
        vm.serializeAddress(k, "RWAFactory", address(d.factory));
        vm.serializeAddress(k, "INV_ACME", address(d.inv));
        vm.serializeAddress(k, "GOLD_1G", address(d.gold));
        vm.serializeAddress(k, "DefiLendingVault", address(d.vault));
        vm.serializeAddress(k, "RWAMarketplace", address(d.market));
        vm.serializeAddress(k, "AssetOnboarding", address(d.onboarding));
        string memory json = vm.serializeAddress(k, "AssetOnboardingLens", address(d.onboardingLens));
        vm.writeJson(json, string.concat("../deployments/", vm.toString(block.chainid), ".json"));
    }
}
