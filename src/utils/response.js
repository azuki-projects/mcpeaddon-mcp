'use strict';

function toolSuccess(message, opts = {}) {
  const result = {
    success: true,
    message: String(message || 'Operation completed.')
  };
  if (opts.project_id !== undefined) result.project_id = opts.project_id;
  if (opts.file_path !== undefined) result.file_path = opts.file_path;
  if (opts.affected_files !== undefined) result.affected_files = opts.affected_files;
  result.data = opts.data !== undefined ? opts.data : {};
  if (Array.isArray(opts.warnings) && opts.warnings.length > 0) result.warnings = opts.warnings;
  if (Array.isArray(opts.errors) && opts.errors.length > 0) result.errors = opts.errors;
  return result;
}

function toolFailure(message, opts = {}) {
  const result = {
    success: false,
    message: String(message || 'Operation failed.')
  };
  if (opts.project_id !== undefined) result.project_id = opts.project_id;
  if (opts.file_path !== undefined) result.file_path = opts.file_path;
  if (opts.affected_files !== undefined) result.affected_files = opts.affected_files;
  result.data = opts.data !== undefined ? opts.data : null;
  result.errors = Array.isArray(opts.errors) && opts.errors.length > 0
    ? opts.errors
    : [{ code: opts.code || 'ERROR', message: result.message }];
  if (Array.isArray(opts.warnings) && opts.warnings.length > 0) result.warnings = opts.warnings;
  return result;
}

module.exports = {
  toolSuccess,
  toolFailure
};
