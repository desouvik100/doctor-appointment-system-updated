
const TenantManager = require('../utils/tenantManager');

const identifyTenant = async (req, res, next) => {
  try {
    let tenantIdentifier = null;
    let tenant = null;
    const host = req.get('host') || '';
    const subdomain = host.split('.')[0];
    const tenantHeader = req.get('X-Tenant-ID');
    const tenantQuery = req.query.tenant;
    if (tenantHeader) {
      tenantIdentifier = tenantHeader;
   } else if (tenantQuery) {
      tenantIdentifier = tenantQuery;
    } else if (subdomain && subdomain !== 'localhost' && subdomain !== '127') {
      tenantIdentifier = subdomain;
    } else {
      tenantIdentifier = 'default';
    }
   tenant = await TenantManager.getTenantBySubdomain(tenantIdentifier);
    
    if (!tenant) {
      return res.status(404).json({
        error: 'Tenant not found',
        message: `No tenant found for identifier: ${tenantIdentifier}`,
        code: 'TENANT_NOT_FOUND'
      });
    } 
    req.tenant = tenant;
    req.tenantId = tenant.id;
    res.set('X-Tenant-Name', tenant.name);
    res.set('X-Tenant-ID', tenant.id);
    
    console.log(`🏢 Request for tenant: ${tenant.name} (${tenant.subdomain})`);
    
    next();
    
  } catch (error) {
    console.error('❌ Tenant identification error:', error.message);
    return res.status(500).json({
      error: 'Tenant identification failed',
      message: error.message, 
      code: 'TENANT_ERROR'
    });
  }
};


const ensureTenantContext = (req, res, next) => {
  if (!req.tenantId) {
    return res.status(400).json({
      error: 'Missing tenant context',
      message: 'Tenant identification is required for this operation',
      code: 'MISSING_TENANT_CONTEXT'
    });
  }
  
  // Add helper function to request for tenant-aware queries
  req.addTenantFilter = (query, params = []) => {
    const tenantFilter = query.includes('WHERE') 
      ? ` AND tenant_id = $${params.length + 1}`
      : ` WHERE tenant_id = $${params.length + 1}`;
    
    return {
      query: query + tenantFilter,
      params: [...params, req.tenantId]
    };
  };
  
  next();
};

/**
 * Middleware for admin-only tenant operations
 */
const requireTenantAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      error: 'Access denied',
      message: 'Admin privileges required for tenant operations',
      code: 'INSUFFICIENT_PRIVILEGES'
    });
  }
  
  next();
};

/**
 * Middleware to validate tenant access for user
 */
const validateTenantAccess = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      error: 'Authentication required',
      message: 'User must be authenticated to access tenant resources',
      code: 'AUTHENTICATION_REQUIRED'
    });
  }
  
  // Check if user belongs to the current tenant
  if (req.user.tenantId !== req.tenantId) {
    return res.status(403).json({
      error: 'Tenant access denied',
      message: 'User does not have access to this tenant',
      code: 'TENANT_ACCESS_DENIED'
    });
  }
  
  next();
};

module.exports = {
  identifyTenant,
  ensureTenantContext,
  requireTenantAdmin,
  validateTenantAccess
};
